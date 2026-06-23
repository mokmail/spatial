# bff/bff/main.py
"""BFF: browser-facing WebSocket orchestrator that proxies to the engine."""
import asyncio
import json
import os
from typing import Any, Dict, List
from urllib.parse import urlparse

import httpx
import websockets
from fastapi import FastAPI, UploadFile, File, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from bff.ollama_proxy import probe_ollama
from bff.schemas import (
    DatasetInfo,
    HealthResponse,
    ModelInfo,
    RunSubmitRequest,
    RunSubmitResponse,
)

app = FastAPI(title="SpatialClaw BFF")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

ENGINE_URL = os.environ.get("ENGINE_URL", "http://engine:8125")
OLLAMA_BASE_URL = os.environ.get("OLLAMA_BASE_URL", "http://host.docker.internal:11434")
SHARED_DIR = os.environ.get("SHARED_DIR", "/shared")


@app.get("/api/health", response_model=HealthResponse)
async def health():
    reachable, models = await probe_ollama(OLLAMA_BASE_URL)
    gpu = False
    active = 0
    try:
        async with httpx.AsyncClient(timeout=3) as c:
            r = await c.get(f"{ENGINE_URL}/health")
            if r.status_code == 200:
                ed = r.json()
                gpu = ed.get("gpu_enabled", False)
                active = ed.get("active_runs", 0)
    except Exception:
        pass
    return HealthResponse(
        ollama_reachable=reachable,
        ollama_base_url=OLLAMA_BASE_URL,
        gpu_enabled=gpu,
        active_runs=active,
        models=models,
    )


@app.get("/api/datasets", response_model=List[DatasetInfo])
async def datasets():
    async with httpx.AsyncClient(timeout=10) as c:
        r = await c.get(f"{ENGINE_URL}/datasets")
        r.raise_for_status()
        return r.json()


@app.get("/api/models", response_model=List[ModelInfo])
async def models():
    reachable, mods = await probe_ollama(OLLAMA_BASE_URL)
    return mods


@app.post("/api/upload", response_model=Dict[str, Any])
async def upload(file: UploadFile = File(...)):
    """Save an uploaded image/video to /shared/uploads and return its path."""
    import os
    import uuid
    ext = os.path.splitext(file.filename or "")[1] or ""
    name = f"{uuid.uuid4().hex[:12]}{ext}"
    upload_dir = os.path.join(SHARED_DIR, "uploads")
    os.makedirs(upload_dir, exist_ok=True)
    dest = os.path.join(upload_dir, name)
    with open(dest, "wb") as f:
        f.write(await file.read())
    return {"path": dest, "filename": name}


@app.post("/api/run", response_model=RunSubmitResponse)
async def submit_run(req: RunSubmitRequest):
    """Submit a run to the engine; return run_id + the BFF WS URL."""
    async with httpx.AsyncClient(timeout=10) as c:
        r = await c.post(f"{ENGINE_URL}/run", json=req.model_dump())
        r.raise_for_status()
        run_id = r.json()["run_id"]
    return RunSubmitResponse(run_id=run_id, ws_url=f"/run/ws/{run_id}")


@app.websocket("/run/ws/{run_id}")
async def relay_events(ws: WebSocket, run_id: str):
    """Relay engine WS events to the browser."""
    await ws.accept()

    # Build the engine WebSocket URL from the engine HTTP URL
    parsed = urlparse(ENGINE_URL)
    engine_ws_scheme = "ws" if parsed.scheme == "http" else "wss"
    engine_ws_host = parsed.netloc or parsed.path
    engine_ws_url = f"{engine_ws_scheme}://{engine_ws_host}/run/{run_id}/events"

    try:
        async with websockets.connect(engine_ws_url) as upstream:
            async def pump_upstream():
                async for msg in upstream:
                    await ws.send_text(msg)

            async def pump_downstream():
                try:
                    while True:
                        await ws.receive_text()
                except WebSocketDisconnect:
                    pass

            await asyncio.gather(pump_upstream(), pump_downstream())
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        try:
            await ws.send_json({"run_id": run_id, "event_type": "error", "data": {"error": str(exc)}})
        except Exception:
            pass
    finally:
        try:
            await ws.close()
        except Exception:
            pass