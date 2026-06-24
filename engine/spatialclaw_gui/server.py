# engine/spatialclaw_gui/server.py
"""FastAPI engine server: runs SpatialClaw and streams events over WS."""
import asyncio
import glob
import json
import os
import uuid
from pathlib import Path
from typing import Any, Dict, List

import httpx
from fastapi import FastAPI, WebSocket, WebSocketDisconnect

from spatialclaw_gui.gpu_stub import install_gpu_stubs, is_gpu_enabled
from spatialclaw_gui.ollama_config import write_model_config
from spatialclaw_gui.orchestrator import (
    InteractiveSample,
    _parse_show_images,
    make_streaming_workflow,
    run_interactive,
)
from spatialclaw_gui.schemas import (
    DatasetInfo,
    HealthResponse,
    ModelInfo,
    RunRequest,
    RunResponse,
)

app = FastAPI(title="SpatialClaw Engine")

# Active runs: run_id -> {"task": asyncio.Task, "events": asyncio.Queue}
_runs: Dict[str, Dict[str, Any]] = {}

_REPO_DIR = os.environ.get("SPATIALCLAW_REPO_DIR", "/SpatialClaw")
_MODEL_CONFIG_DIR = os.path.join(_REPO_DIR, "spatial_agent", "config", "model")
_DATASET_CONFIG_DIR = os.path.join(_REPO_DIR, "spatial_agent", "config", "dataset")


@app.get("/health", response_model=HealthResponse)
async def health():
    ollama_url = os.environ.get("OLLAMA_BASE_URL", "").replace("/v1", "")
    reachable = False
    try:
        async with httpx.AsyncClient(timeout=3) as c:
            r = await c.get(f"{ollama_url}/api/tags")
            reachable = r.status_code == 200
    except Exception:
        pass
    return HealthResponse(
        ollama_reachable=reachable,
        ollama_base_url=ollama_url,
        gpu_enabled=is_gpu_enabled(),
        active_runs=len(_runs),
    )


@app.get("/datasets", response_model=List[DatasetInfo])
async def list_datasets():
    datasets = []
    for path in sorted(glob.glob(os.path.join(_DATASET_CONFIG_DIR, "*.json"))):
        try:
            data = json.loads(open(path).read())
        except Exception:
            continue
        datasets.append(DatasetInfo(
            name=os.path.splitext(os.path.basename(path))[0],
            config_path=path,
            benchmark=data.get("benchmark", ""),
            tools_to_use=data.get("tools_to_use", []),
            question_types=data.get("question_type"),
        ))
    return datasets


@app.get("/models", response_model=List[ModelInfo])
async def list_models():
    ollama_url = os.environ.get("OLLAMA_BASE_URL", "").replace("/v1", "")
    try:
        async with httpx.AsyncClient(timeout=5) as c:
            r = await c.get(f"{ollama_url}/api/tags")
            data = r.json()
    except Exception:
        return []
    results = []
    for m in data.get("models", []):
        tag = m.get("name", "")
        fams = (m.get("details", {}) or {}).get("families") or []
        family = fams[0] if fams else None
        results.append(ModelInfo(
            tag=tag,
            family=family,
            size_bytes=m.get("size"),
            is_vision=None,
        ))
    return results


@app.post("/run", response_model=RunResponse)
async def submit_run(req: RunRequest):
    run_id = str(uuid.uuid4())[:12]
    queue: asyncio.Queue = asyncio.Queue()
    task = asyncio.create_task(_execute_run(run_id, req, queue))
    _runs[run_id] = {"task": task, "events": queue}
    return RunResponse(run_id=run_id, status="started")


async def _execute_run(run_id: str, req: RunRequest, queue: asyncio.Queue):
    """Build config, install GPU stubs, run the workflow, push events to queue.

    Does NOT pop from _runs — the stream_events WS handler cleans up after
    the browser drains the event queue. This avoids a race where the run
    finishes and pops itself before the WS connects.
    """
    try:
        # 1. Write model config JSON targeting Ollama
        base_url = os.environ.get("OLLAMA_BASE_URL", "")
        if not base_url:
            raise RuntimeError(
                "OLLAMA_BASE_URL is not set. Configure it in .env or docker-compose.yml "
                "(e.g. http://host.docker.internal:11434/v1)."
            )
        model_cfg_path = os.path.join(_MODEL_CONFIG_DIR, f"ollama_{run_id}.json")
        write_model_config(
            path=Path(model_cfg_path),
            model_tag=req.model_tag,
            base_url=base_url,
            role_overrides=req.role_overrides,
        )

        # 2. Build SpatialAgentConfig
        from spatial_agent.config import SpatialAgentConfig, set_config
        config = SpatialAgentConfig()
        config.update_from_model_json(model_cfg_path)
        config.llm_model = req.model_tag
        config.llm_base_url = base_url
        config.llm_api_key = "bearer"

        if req.mode == "benchmark" and req.dataset_config:
            ds_path = os.path.join(_DATASET_CONFIG_DIR, f"{req.dataset_config}.json")
            if not os.path.exists(ds_path):
                raise FileNotFoundError(f"Dataset config not found: {ds_path}")
            config.update_from_dataset_json(ds_path)
        config.executor_type = req.executor_type
        config.concurrency = req.concurrency
        config.max_steps = req.max_steps
        config.reconstruct_backend = req.reconstruct_backend
        config.enable_reflection = req.enable_reflection
        config.generate_report = True

        work_dir = "/shared/reports"
        config.work_dir = work_dir
        os.makedirs(work_dir, exist_ok=True)
        set_config(config)

        # 3. Install GPU stubs if no GPU server
        install_gpu_stubs()

        await queue.put({"run_id": run_id, "event_type": "run_started", "data": {"mode": req.mode}})

        # 4. Build streaming workflow with live event push to the async queue
        workflow, streaming_logger = make_streaming_workflow(config, run_id=run_id, queue=queue)

        # 5. Run
        if req.mode == "interactive":
            print(f"[DEBUG server] req.image_paths={req.image_paths}")
            sample = InteractiveSample.from_paths(
                question=req.question or "",
                image_paths=req.image_paths,
                video_path=req.video_path,
                num_frames=req.num_frames,
                sample_id=run_id,
            )
            print(f"[DEBUG server] sample.images count={len(sample.images)}, sample.image_groups={sample.image_groups}")
            result = await run_interactive(workflow, sample, streaming_logger)
        else:
            result = await _run_benchmark_sample(workflow, streaming_logger, req, queue)

        # 6. Drain remaining events
        for ev in streaming_logger.drain():
            data = {k: v for k, v in ev.items() if k not in ("event_type", "session_id", "step_index", "timestamp")}
            stdout = data.get("stdout")
            if isinstance(stdout, str):
                show_images = _parse_show_images(stdout)
                if show_images:
                    data["show_images"] = show_images
            await queue.put({
                "run_id": run_id,
                "event_type": ev["event_type"],
                "session_id": ev.get("session_id"),
                "step_index": ev.get("step_index"),
                "data": data,
            })

        await queue.put({
            "run_id": run_id,
            "event_type": "run_completed",
            "data": {
                "final_answer": result.get("final_answer"),
                "termination_reason": result.get("termination_reason"),
                "step_count": result.get("step_count"),
                "usage": result.get("usage"),
            },
        })
        workflow.shutdown()
    except Exception as exc:
        import traceback
        await queue.put({
            "run_id": run_id,
            "event_type": "run_error",
            "data": {"error": str(exc), "traceback": traceback.format_exc()},
        })
    finally:
        # Sentinel: tells the WS handler the run is done.
        # Do NOT pop from _runs here — the WS handler cleans up after draining.
        await queue.put({"run_id": run_id, "event_type": "run_end", "data": {}})


async def _run_benchmark_sample(workflow, streaming_logger, req: RunRequest, queue):
    """Run the first sample of a selected benchmark."""
    from spatial_agent.evals.factory import BenchmarkFactory
    from spatial_agent.config import get_config
    config = get_config()
    benchmark = BenchmarkFactory.create_benchmark(
        config.benchmark, question_type=config.question_type
    )
    if not benchmark or not benchmark.data:
        raise RuntimeError(f"Benchmark '{config.benchmark}' has no data. Download the dataset first.")
    sample = benchmark.data[0]
    if hasattr(sample, "ensure_frames_loaded"):
        sample.ensure_frames_loaded()
    instruction = f"{sample.question}\n\n{getattr(benchmark, 'data_specific_prompt', '')}"
    if hasattr(sample, "choices") and sample.choices:
        if isinstance(sample.choices, dict):
            for letter, text in sample.choices.items():
                instruction += f"\n{letter}. {text}"
        elif isinstance(sample.choices, list):
            for i, text in enumerate(sample.choices):
                instruction += f"\n{chr(65 + i)}. {text}"
    result = await workflow.arun(
        instruction=instruction,
        images=sample.images,
        answer=getattr(sample, "answer", None),
        session_id=str(sample.sample_id),
        frame_indices=getattr(sample, "frame_indices", None),
        video_source=getattr(sample, "video", None),
        fps=getattr(sample, "fps", None),
        total_video_frames=getattr(sample, "total_video_frames", None),
        duration_sec=getattr(sample, "duration_sec", None),
        defer_report=False,
    )
    return result


@app.websocket("/run/{run_id}/events")
async def stream_events(ws: WebSocket, run_id: str):
    await ws.accept()
    run = _runs.get(run_id)
    if not run:
        await ws.send_json({"run_id": run_id, "event_type": "error", "data": {"error": "unknown run_id"}})
        await ws.close()
        return
    queue: asyncio.Queue = run["events"]
    try:
        while True:
            event = await queue.get()
            await ws.send_json(event)
            if event.get("event_type") in ("run_end", "run_error"):
                break
    except WebSocketDisconnect:
        pass
    finally:
        # Clean up the run now that the WS has drained the queue.
        _runs.pop(run_id, None)
        await ws.close()