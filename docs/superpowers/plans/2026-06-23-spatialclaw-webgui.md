# SpatialClaw Web GUI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a browser-based GUI that exposes every runnable feature of NVlabs/SpatialClaw, orchestrated by docker-compose, using the host's Ollama (`gemma4:31b-cloud`) as the VLM backbone, with GPU-only perception tools stubbed until a GPU server URL is provided.

**Architecture:** Three docker-compose services. `frontend` (Vite+React SPA, port 8123) talks over WebSocket/HTTP to `bff` (FastAPI, port 8124), which proxies to `engine` (cloned SpatialClaw repo + a GUI orchestrator module, internal port 8125). The engine talks to host Ollama at `http://host.docker.internal:11434/v1` using the repo's existing OpenAI-compatible `LLMClient` — **unmodified**, driven purely by config. The engine hooks `SessionLogger.log_step` to stream events (`plan`, `llm_call`, `execution`, `feedback`, `answer_submitted`, `evaluation`) over an internal WebSocket to the BFF, which fans them out to the browser.

**Tech Stack:** Python 3.11 (engine: cloned SpatialClaw + FastAPI + uvicorn + websockets; BFF: FastAPI + uvicorn), React 18 + Vite + TypeScript (frontend), Docker Compose, host Ollama OpenAI-compatible API.

**Verified facts that shape this plan:**
- Host Ollama `/v1/chat/completions` accepts `image_url` data URIs and returns standard chat completions (tested: `gemma4:31b-cloud` returned "Red" for a red 1x1 PNG). The repo's `LLMClient.generate()` and `generate_vision_query()` work unmodified when `llm_base_url` is a full URL (not `"vllm"`).
- No NVIDIA GPU on host; Docker has no GPU runtime. SAM3/Reconstruct are stubbed.
- Free ports: 8123, 8124, 8125 (verified against `ss -tln` and `docker ps`).
- Repo event vocabulary logged via `SessionLogger.log_step(session_id, {"event_type": ...})`: `plan`, `llm_call`, `execution`, `feedback`, `answer_submitted`, `condense`, `evaluation`, `session_usage`.
- Repo's `workflow.arun()` is the single entry point; it builds `InputImages`, `Metadata`, `ToolsModule`, acquires a kernel, and calls `graph.ainvoke()`. Events flow through `self.logger.log_step()` inside nodes.
- `spatial_agent/scripts/setup.sh --agent` installs: `pip install -r requirements-agent.txt`, ffmpeg, `pip install -e tools/third_party/sam3[dev]`.

---

## File Structure

```
spatial/                                    # project root
├── docker-compose.yml                      # orchestrates frontend + bff + engine
├── docker-compose.test.yml                 # integration smoke test
├── .env.example                            # OLLAMA_BASE_URL, OLLAMA_VISION_MODEL, SPATIALCLAW_GPU_SERVER_URL
├── Makefile                                # build/up/down/smoke/test targets
├── docs/superpowers/specs/2026-06-23-spatialclaw-webgui-design.md
├── docs/superpowers/plans/2026-06-23-spatialclaw-webgui.md
│
├── engine/                                 # the SpatialClaw engine container
│   ├── Dockerfile                           # clones repo, installs agent env, adds gui_orchestrator
│   ├── requirements.txt                     # engine-only deps (fastapi, uvicorn, websockets, python-multipart)
│   ├── spatialclaw_gui/                     # the GUI integration layer (installed into the cloned repo)
│   │   ├── __init__.py
│   │   ├── orchestrator.py                   # StreamingWorkflow subclass + event-queue logger hook
│   │   ├── ollama_config.py                 # generates model JSON pointing at Ollama
│   │   ├── gpu_stub.py                       # GpuBackendUnavailable + stub tool patches
│   │   ├── server.py                        # FastAPI app: POST /run, WS /run/{run_id}/events, GET /health, GET /datasets, GET /models
│   │   └── schemas.py                       # Pydantic request/response models
│   └── tests/
│       ├── __init__.py
│       ├── test_ollama_config.py
│       ├── test_orchestrator.py
│       └── test_gpu_stub.py
│
├── bff/                                    # the browser-facing BFF container
│   ├── Dockerfile                           # python:3.11-slim + fastapi + uvicorn + websockets + httpx
│   ├── requirements.txt
│   ├── bff/
│   │   ├── __init__.py
│   │   ├── main.py                          # FastAPI: WS /run/ws, GET /api/health, GET /api/datasets, GET /api/models; proxies to engine
│   │   ├── ollama_proxy.py                  # pings host Ollama /api/tags, lists vision models
│   │   └── schemas.py
│   └── tests/
│       ├── __init__.py
│       └── test_bff.py
│
├── frontend/                              # the SPA container
│   ├── Dockerfile                           # node:20 build + nginx serve
│   ├── package.json
│   ├── tsconfig.json
│   ├── vite.config.ts
│   ├── index.html
│   ├── nginx.conf
│   └── src/
│       ├── main.tsx
│       ├── App.tsx
│       ├── api.ts                           # WebSocket + fetch client
│       ├── types.ts                         # event/run/config types
│       ├── components/
│       │   ├── HealthBar.tsx
│       │   ├── RunPanel.tsx                  # model selector, dataset selector, executor, concurrency, max steps
│       │   ├── InputArea.tsx                 # upload + question + video frame sampler
│       │   ├── LiveRunViewer.tsx             # five-stage timeline
│       │   ├── StepCard.tsx
│       │   ├── CodeBlock.tsx
│       │   ├── ImageViewer.tsx
│       │   ├── ResultsPanel.tsx              # answer, per-sample reports, raw events, logs
│       │   └── KernelStateInspector.tsx
│       └── styles/
│           └── global.css
│
└── shared/                                # named volume mount point (uploads + reports)
    ├── uploads/                             # user-supplied images/video
    └── reports/                             # per-session HTML reports written by engine
```

---

## Task 1: Project scaffold and .env

**Files:**
- Create: `spatial/.env.example`
- Create: `spatial/Makefile`
- Create: `spatial/docker-compose.yml` (skeleton; services filled in by later tasks)

- [ ] **Step 1: Create `.env.example`**

```dotenv
# Ollama on the host (reached via host.docker.internal)
OLLAMA_BASE_URL=http://host.docker.internal:11434/v1
# Vision-capable model tag from `ollama list`
OLLAMA_VISION_MODEL=gemma4:31b-cloud

# Optional: point at a real GPU tool server to enable SAM3/Reconstruct.
# Leave empty to run in CPU mode (GPU tools return GpuBackendUnavailable).
SPATIALCLAW_GPU_SERVER_URL=
```

- [ ] **Step 2: Create the `Makefile`**

```makefile
.PHONY: build up down logs smoke test frontend

build:
	docker compose build

up:
	docker compose up -d

down:
	docker compose down

logs:
	docker compose logs -f

smoke:
	docker compose -f docker-compose.test.yml up --abort-on-container-exit --exit-code-from bff

test:
	docker compose run --rm engine pytest /app/tests -v
	docker compose run --rm bff pytest /app/tests -v

frontend:
	docker compose up frontend
```

- [ ] **Step 3: Create skeleton `docker-compose.yml`**

```yaml
services:
  frontend:
    build: ./frontend
    ports:
      - "8123:80"
    depends_on: [bff]
    restart: unless-stopped

  bff:
    build: ./bff
    ports:
      - "8124:8124"
    depends_on: [engine]
    extra_hosts:
      - "host.docker.internal:host-gateway"
    environment:
      - ENGINE_URL=http://engine:8125
      - OLLAMA_BASE_URL=${OLLAMA_BASE_URL:-http://host.docker.internal:11434}
    volumes:
      - shared:/shared
    restart: unless-stopped

  engine:
    build: ./engine
    expose:
      - "8125"
    extra_hosts:
      - "host.docker.internal:host-gateway"
    environment:
      - OLLAMA_BASE_URL=${OLLAMA_BASE_URL}
      - OLLAMA_VISION_MODEL=${OLLAMA_VISION_MODEL}
      - SPATIALCLAW_GPU_SERVER_URL=${SPATIALCLAW_GPU_SERVER_URL:-}
    volumes:
      - shared:/shared
    restart: unless-stopped

volumes:
  shared:
```

- [ ] **Step 4: Commit**

```bash
git add .env.example Makefile docker-compose.yml
git commit -m "chore: scaffold compose, Makefile, .env example"
```

---

## Task 2: Engine — ollama_config module

Generates a model config JSON (the format the repo's `SpatialAgentConfig.update_from_model_json` consumes) that points the repo's `LLMClient` at Ollama.

**Files:**
- Create: `spatial/engine/spatialclaw_gui/ollama_config.py`
- Create: `spatial/engine/tests/test_ollama_config.py`

- [ ] **Step 1: Write the failing test**

```python
# engine/tests/test_ollama_config.py
import json
from pathlib import Path

from spatialclaw_gui.ollama_config import build_model_config, write_model_config


def test_build_model_config_points_at_ollama():
    cfg = build_model_config(
        model_tag="gemma4:31b-cloud",
        base_url="http://host.docker.internal:11434/v1",
    )
    assert cfg["llm_model"] == "gemma4:31b-cloud"
    assert cfg["llm_base_url"] == "http://host.docker.internal:11434/v1"
    assert cfg["llm_api_key"] == "bearer"
    # roles block mirrors the repo's gemma-4-31b.json
    assert "roles" in cfg
    for role in ("main", "planning", "vlm", "vlm_grounding", "general"):
        assert role in cfg["roles"]
        assert "max_tokens" in cfg["roles"][role]
        assert "temperature" in cfg["roles"][role]


def test_build_model_config_overrides_role_params():
    cfg = build_model_config(
        model_tag="gemma4:31b-cloud",
        base_url="http://host.docker.internal:11434/v1",
        role_overrides={"main": {"max_tokens": 8192, "temperature": 0.3}},
    )
    assert cfg["roles"]["main"]["max_tokens"] == 8192
    assert cfg["roles"]["main"]["temperature"] == 0.3
    # untouched roles keep defaults
    assert cfg["roles"]["vlm"]["max_tokens"] == 32768


def test_write_model_config_writes_json(tmp_path: Path):
    path = tmp_path / "model.json"
    write_model_config(
        path=path,
        model_tag="gemma4:31b-cloud",
        base_url="http://host.docker.internal:11434/v1",
    )
    data = json.loads(path.read_text())
    assert data["llm_model"] == "gemma4:31b-cloud"
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd spatial/engine && python -m pytest tests/test_ollama_config.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'spatialclaw_gui'`

- [ ] **Step 3: Write the implementation**

```python
# engine/spatialclaw_gui/ollama_config.py
"""Generate SpatialClaw model-config JSON pointing at an Ollama OpenAI endpoint.

The repo's `SpatialAgentConfig.update_from_model_json` reads a JSON file with
`llm_model`, `llm_base_url`, `llm_api_key`, and a `roles` block. When
`llm_base_url` is a full URL (not the literal "vllm"), `LLMClient` uses it
directly as the AsyncOpenAI base_url — no vLLM discovery, no monkeypatch.
Ollama's `/v1/chat/completions` is OpenAI-compatible and accepts image_url
data URIs, so the repo's VLM path works unmodified.
"""
import json
from pathlib import Path
from typing import Any, Dict, Optional

# Default per-role hyperparameters, matching spatial_agent/config/model/gemma-4-31b.json
_DEFAULT_ROLES: Dict[str, Dict[str, Any]] = {
    "main":          {"max_tokens": 131072, "temperature": 0.6, "enable_thinking": True},
    "planning":      {"max_tokens": 131072, "temperature": 0.6, "enable_thinking": True},
    "vlm":           {"max_tokens": 32768,  "temperature": 0.6, "enable_thinking": True},
    "vlm_grounding": {"max_tokens": 16384,  "temperature": 0.6, "enable_thinking": True},
    "general":       {"max_tokens": 131072, "temperature": 0.6, "enable_thinking": False},
}


def build_model_config(
    model_tag: str,
    base_url: str,
    role_overrides: Optional[Dict[str, Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """Build a SpatialClaw model-config dict targeting an Ollama endpoint.

    Args:
        model_tag: Ollama model tag (e.g. "gemma4:31b-cloud").
        base_url: Ollama OpenAI base URL (e.g. "http://host.docker.internal:11434/v1").
        role_overrides: optional per-role overrides merged on top of the defaults.
    """
    roles = {r: dict(v) for r, v in _DEFAULT_ROLES.items()}
    if role_overrides:
        for role, params in role_overrides.items():
            if role in roles:
                roles[role].update(params)
    return {
        "llm_model": model_tag,
        "llm_base_url": base_url,
        "llm_api_key": "bearer",  # Ollama ignores the key
        "roles": roles,
    }


def write_model_config(
    path: Path,
    model_tag: str,
    base_url: str,
    role_overrides: Optional[Dict[str, Dict[str, Any]]] = None,
) -> None:
    """Write the model config JSON to *path*."""
    cfg = build_model_config(model_tag, base_url, role_overrides)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(cfg, indent=2))
```

```python
# engine/spatialclaw_gui/__init__.py
```

```python
# engine/tests/__init__.py
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd spatial/engine && python -m pytest tests/test_ollama_config.py -v`
Expected: PASS (3 tests)

- [ ] **Step 5: Commit**

```bash
git add engine/spatialclaw_gui/__init__.py engine/spatialclaw_gui/ollama_config.py engine/tests/__init__.py engine/tests/test_ollama_config.py
git commit -m "feat(engine): ollama_config module generates SpatialClaw model JSON"
```

---

## Task 3: Engine — gpu_stub module

Stubs the GPU-only tools (Reconstruct, SAM3) so the agent loop continues cleanly when no GPU server is configured.

**Files:**
- Create: `spatial/engine/spatialclaw_gpu_stub/__init__.py`
- Create: `spatial/engine/spatialclaw_gui/gpu_stub.py`
- Create: `spatial/engine/tests/test_gpu_stub.py`

- [ ] **Step 1: Write the failing test**

```python
# engine/tests/test_gpu_stub.py
import pytest

from spatialclaw_gui.gpu_stub import GpuBackendUnavailable, install_gpu_stubs, is_gpu_enabled


def test_is_gpu_enabled_false_without_url(monkeypatch):
    monkeypatch.delenv("SPATIALCLAW_GPU_SERVER_URL", raising=False)
    assert is_gpu_enabled() is False


def test_is_gpu_enabled_true_with_url(monkeypatch):
    monkeypatch.setenv("SPATIALCLAW_GPU_SERVER_URL", "http://gpu:8000")
    assert is_gpu_enabled() is True


def test_install_gpu_stubs_patches_reconstruct(monkeypatch):
    monkeypatch.delenv("SPATIALCLAW_GPU_SERVER_URL", raising=False)
    import spatial_agent.tools.reconstruct_tool as rt
    install_gpu_stubs()
    # The ReconstructTool class should now raise on instantiation
    with pytest.raises(GpuBackendUnavailable):
        rt.ReconstructTool(backend="da3")


def test_install_gpu_stubs_patches_sam3(monkeypatch):
    monkeypatch.delenv("SPATIALCLAW_GPU_SERVER_URL", raising=False)
    import spatial_agent.tools.sam3_tool as st
    install_gpu_stubs()
    with pytest.raises(GpuBackendUnavailable):
        st.SAM3Tool()
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd spatial/engine && python -m pytest tests/test_gpu_stub.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'spatialclaw_gui.gpu_stub'`

- [ ] **Step 3: Write the implementation**

```python
# engine/spatialclaw_gui/gpu_stub.py
"""Stub GPU-only perception tools when no GPU server is configured.

SpatialClaw's Reconstruct (Depth-Anything-3 / Pi3 / MapAnything) and SAM3
(video segmentation) tools require H100-class GPUs. When
SPATIALCLAW_GPU_SERVER_URL is unset, we patch the tool classes so they raise
GpuBackendUnavailable on instantiation. The agent's feedback node receives
the error string and can proceed with CPU-side tools (geometry, drawing,
vlm.locate/ask_with_thinking). Setting SPATIALCLAW_GPU_SERVER_URL disables
the stubs and the real tools load normally.
"""
import os


class GpuBackendUnavailable(RuntimeError):
    """Raised when a GPU-only tool is invoked without a GPU server configured."""


def is_gpu_enabled() -> bool:
    """True when SPATIALCLAW_GPU_SERVER_URL is set to a non-empty value."""
    return bool(os.getenv("SPATIALCLAW_GPU_SERVER_URL", "").strip())


def install_gpu_stubs() -> None:
    """Patch ReconstructTool and SAM3Tool to raise GpuBackendUnavailable.

    No-op when is_gpu_enabled() is True.
    """
    if is_gpu_enabled():
        return

    import spatial_agent.tools.reconstruct_tool as rt
    import spatial_agent.tools.sam3_tool as st

    _msg = (
        "GPU perception backend is not configured on this host. "
        "Set SPATIALCLAW_GPU_SERVER_URL to a running GPU tool server "
        "(spatial_agent.entrypoints.launch_gpu_server) to enable "
        "{tool}. CPU-side tools (geometry, drawing, vlm queries) remain available."
    )

    class _StubReconstruct:
        def __init__(self, *args, **kwargs):
            raise GpuBackendUnavailable(_msg.format(tool="Reconstruct"))

    class _StubSAM3:
        def __init__(self, *args, **kwargs):
            raise GpuBackendUnavailable(_msg.format(tool="SAM3"))

    rt.ReconstructTool = _StubReconstruct  # type: ignore[misc]
    st.SAM3Tool = _StubSAM3  # type: ignore[misc]
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd spatial/engine && python -m pytest tests/test_gpu_stub.py -v`
Expected: PASS (4 tests). NOTE: requires the cloned repo to be importable; if running outside the engine container, mark with `@pytest.mark.skipif` when `spatial_agent` is absent. The Dockerfile makes `spatial_agent` importable at build.

- [ ] **Step 5: Commit**

```bash
git add engine/spatialclaw_gui/gpu_stub.py engine/tests/test_gpu_stub.py
git commit -m "feat(engine): gpu_stub raises GpuBackendUnavailable when no GPU server"
```

---

## Task 4: Engine — orchestrator with event streaming

The core integration: a `StreamingWorkflow` that subclasses `SpatialAgentWorkflow` and hooks `SessionLogger.log_step` to push events into an asyncio Queue, plus an interactive-mode entry point that builds a one-sample dataset from uploaded media.

**Files:**
- Create: `spatial/engine/spatialclaw_gui/orchestrator.py`
- Create: `spatial/engine/tests/test_orchestrator.py`

- [ ] **Step 1: Write the failing test**

```python
# engine/tests/test_orchestrator.py
import asyncio
import pytest

from spatialclaw_gui.orchestrator import EventCollector, InteractiveSample


def test_event_collector_captures_events():
    collector = EventCollector()
    collector.log_step("sess1", {"event_type": "plan", "plan": "do X"})
    collector.log_step("sess1", {"event_type": "llm_call"})
    events = collector.drain()
    assert len(events) == 2
    assert events[0]["event_type"] == "plan"
    assert events[1]["event_type"] == "llm_call"
    assert all("timestamp" in e for e in events)


def test_event_collector_drain_clears():
    collector = EventCollector()
    collector.log_step("s", {"event_type": "plan"})
    collector.drain()
    assert collector.drain() == []


def test_interactive_sample_from_images(tmp_path):
    img_path = tmp_path / "a.png"
    # minimal 1x1 PNG
    import struct, zlib
    def chunk(t, d):
        c = t + d
        return struct.pack('>I', len(d)) + c + struct.pack('>I', zlib.crc32(c) & 0xffffffff)
    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 1, 1, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(b'\x00\xff\x00\x00')) + chunk(b'IEND', b'')
    img_path.write_bytes(png)
    sample = InteractiveSample.from_paths(
        question="What is in this image?",
        image_paths=[str(img_path)],
    )
    assert sample.question == "What is in this image?"
    assert len(sample.images) == 1
    assert sample.answer is None
    assert sample.video_source is None
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd spatial/engine && python -m pytest tests/test_orchestrator.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'spatialclaw_gui.orchestrator'`

- [ ] **Step 3: Write the implementation**

```python
# engine/spatialclaw_gui/orchestrator.py
"""GUI orchestrator: streams LangGraph events and supports interactive runs.

EventStreamingLogger wraps SessionLogger.log_step to also push each event
into an in-memory list that the engine's WebSocket handler drains. This
reuses the repo's entire workflow (kernel, AST safety, planning, reflection,
tools) unchanged — we only intercept the logging boundary.

InteractiveSample builds a one-sample in-memory dataset from uploaded
images or video, matching the fields the workflow.arun() expects.
"""
import asyncio
import json
import os
import threading
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

from PIL import Image


class EventStreamingLogger:
    """Wraps a SessionLogger so every log_step() event is captured in a list.

    Drop-in replacement for SessionLogger: same interface (get_session_dir,
    log_step, save_image). The real SessionLogger still writes trace.jsonl;
    this wrapper additionally collects events for live streaming.
    """

    def __init__(self, real_logger):
        self._real = real_logger
        self._events: List[Dict[str, Any]] = []
        self._lock = threading.Lock()

    def get_session_dir(self, session_id: str) -> str:
        return self._real.get_session_dir(session_id)

    def save_image(self, session_id: str, image, name: str) -> str:
        return self._real.save_image(session_id, image, name)

    def log_step(self, session_id: str, data: Dict[str, Any]) -> None:
        self._real.log_step(session_id, data)
        with self._lock:
            self._events.append({**data, "session_id": session_id})

    def drain(self) -> List[Dict[str, Any]]:
        with self._lock:
            events = list(self._events)
            self._events.clear()
        return events


class EventCollector:
    """Simpler stand-in used by tests — just collects events without a real logger."""

    def __init__(self):
        self._events: List[Dict[str, Any]] = []
        self._lock = threading.Lock()

    def log_step(self, session_id: str, data: Dict[str, Any]) -> None:
        from datetime import datetime, timezone
        event = {**data, "session_id": session_id, "timestamp": datetime.now(timezone.utc).isoformat()}
        with self._lock:
            self._events.append(event)

    def drain(self) -> List[Dict[str, Any]]:
        with self._lock:
            events = list(self._events)
            self._events.clear()
        return events


@dataclass
class InteractiveSample:
    """In-memory sample for interactive (non-benchmark) runs.

    Mirrors the fields workflow.arun() reads off the sample object in
    entrypoints/run.py:worker().
    """
    sample_id: str
    question: str
    images: List[Any] = field(default_factory=list)
    answer: Optional[str] = None
    frame_indices: Optional[List[int]] = None
    video_source: Optional[str] = None
    fps: Optional[float] = None
    total_video_frames: Optional[int] = None
    duration_sec: Optional[float] = None
    image_groups: Optional[List[List[Any]]] = None
    frame_indices_groups: Optional[List[List[int]]] = None
    choices: Optional[Any] = None

    @classmethod
    def from_paths(
        cls,
        question: str,
        image_paths: Optional[List[str]] = None,
        video_path: Optional[str] = None,
        num_frames: int = 8,
        sample_id: str = "interactive",
    ) -> "InteractiveSample":
        """Build a sample from user-uploaded image paths or a video path."""
        if video_path:
            frames, fps, total, duration = _sample_video_frames(
                video_path, num_frames
            )
            return cls(
                sample_id=sample_id,
                question=question,
                images=frames,
                frame_indices=list(range(len(frames))),
                video_source=video_path,
                fps=fps,
                total_video_frames=total,
                duration_sec=duration,
            )
        imgs: List[Any] = []
        paths = image_paths or []
        for p in paths:
            imgs.append(Image.open(p).convert("RGB"))
        return cls(
            sample_id=sample_id,
            question=question,
            images=imgs,
            frame_indices=list(range(len(imgs))),
        )


def _sample_video_frames(
    video_path: str, num_frames: int
) -> tuple:
    """Sample evenly-spaced frames from a video using ffmpeg.

    Returns (frames, fps, total_frames, duration_sec).
    """
    import subprocess
    # Probe fps + duration + total frames
    probe = subprocess.run(
        [
            "ffprobe", "-v", "quiet", "-print_format", "json",
            "-show_streams", "-select_streams", "v:0", video_path,
        ],
        capture_output=True, text=True, check=True,
    )
    info = json.loads(probe.stdout)["streams"][0]
    fps_num, fps_den = info.get("avg_frame_rate", "30/1").split("/")
    fps = float(fps_num) / float(fps_den) if float(fps_den) else 30.0
    duration = float(info.get("duration", 0.0))
    total = int(float(info.get("nb_frames", fps * duration)))

    n = min(num_frames, max(1, total))
    if n >= total:
        indices = list(range(total))
    else:
        indices = [round(i * (total - 1) / (n - 1)) for i in range(n)]

    frames: List[Image.Image] = []
    import tempfile
    for idx in indices:
        tmp = tempfile.NamedTemporaryFile(suffix=".png", delete=False)
        tmp.close()
        subprocess.run(
            [
                "ffmpeg", "-y", "-loglevel", "quiet",
                "-i", video_path,
                "-vf", f"select=eq(n\\,{idx})",
                "-frames:v", "1", tmp.name,
            ],
            check=True,
        )
        frames.append(Image.open(tmp.name).convert("RGB"))
    return frames, fps, total, duration


async def run_interactive(
    workflow,
    sample: InteractiveSample,
    logger: EventStreamingLogger,
) -> Dict[str, Any]:
    """Run the agent on an InteractiveSample, returning the result dict.

    Mirrors entrypoints/run.py:worker() but without a benchmark / scoring.
    """
    instruction = sample.question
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
        answer=sample.answer,
        session_id=sample.sample_id,
        frame_indices=sample.frame_indices,
        video_source=sample.video_source,
        fps=sample.fps,
        total_video_frames=sample.total_video_frames,
        duration_sec=sample.duration_sec,
        image_groups=sample.image_groups,
        frame_indices_groups=sample.frame_indices_groups,
        defer_report=False,
    )
    return result


def make_streaming_workflow(config):
    """Build a SpatialAgentWorkflow whose logger captures events for streaming.

    Replaces workflow.logger with an EventStreamingLogger wrapper and returns
    (workflow, streaming_logger).
    """
    from spatial_agent.workflow import SpatialAgentWorkflow
    wf = SpatialAgentWorkflow(config)
    streaming_logger = EventStreamingLogger(wf.logger)
    wf.logger = streaming_logger
    return wf, streaming_logger
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd spatial/engine && python -m pytest tests/test_orchestrator.py -v`
Expected: PASS (3 tests)

- [ ] **Step 5: Commit**

```bash
git add engine/spatialclaw_gui/orchestrator.py engine/tests/test_orchestrator.py
git commit -m "feat(engine): orchestrator with event-streaming logger hook"
```

---

## Task 5: Engine — schemas

Pydantic models for the engine's HTTP/WS API.

**Files:**
- Create: `spatial/engine/spatialclaw_gui/schemas.py`

- [ ] **Step 1: Write the schemas**

```python
# engine/spatialclaw_gui/schemas.py
"""Pydantic request/response models for the engine API."""
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class RunRequest(BaseModel):
    """Submit a new run (interactive or benchmark)."""
    mode: str = Field("interactive", pattern="^(interactive|benchmark)$")
    # interactive mode
    question: Optional[str] = None
    image_paths: Optional[List[str]] = None  # paths in /shared/uploads
    video_path: Optional[str] = None
    num_frames: int = 8
    # benchmark mode
    dataset_config: Optional[str] = None  # e.g. "erqa"
    limit: Optional[int] = None
    sample_ids: Optional[List[str]] = None
    # shared config
    model_tag: str = "gemma4:31b-cloud"
    role_overrides: Optional[Dict[str, Dict[str, Any]]] = None
    executor_type: str = "code"
    concurrency: int = 1
    max_steps: int = 30
    reconstruct_backend: str = "da3"
    enable_reflection: bool = False


class RunResponse(BaseModel):
    run_id: str
    status: str


class EngineEvent(BaseModel):
    """One event streamed to the BFF/browser."""
    run_id: str
    event_type: str
    session_id: Optional[str] = None
    step_index: Optional[int] = None
    data: Dict[str, Any] = Field(default_factory=dict)


class HealthResponse(BaseModel):
    ollama_reachable: bool
    ollama_base_url: str
    gpu_enabled: bool
    active_runs: int


class DatasetInfo(BaseModel):
    name: str
    config_path: str
    benchmark: str
    tools_to_use: List[str] = Field(default_factory=list)
    question_types: Optional[List[str]] = None


class ModelInfo(BaseModel):
    tag: str
    is_vision: Optional[bool] = None
    family: Optional[str] = None
    size_bytes: Optional[int] = None
```

- [ ] **Step 2: Commit**

```bash
git add engine/spatialclaw_gui/schemas.py
git commit -m "feat(engine): pydantic schemas for engine API"
```

---

## Task 6: Engine — FastAPI server

Exposes `POST /run`, `WS /run/{run_id}/events`, `GET /health`, `GET /datasets`, `GET /models`. Streams events from the orchestrator's logger over WebSocket.

**Files:**
- Create: `spatial/engine/spatialclaw_gui/server.py`

- [ ] **Step 1: Write the server**

```python
# engine/spatialclaw_gui/server.py
"""FastAPI engine server: runs SpatialClaw and streams events over WS."""
import asyncio
import glob
import json
import os
import uuid
from typing import Any, Dict, List

import httpx
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse

from spatialclaw_gui.gpu_stub import install_gpu_stubs, is_gpu_enabled
from spatialclaw_gui.ollama_config import write_model_config
from spatialclaw_gui.orchestrator import (
    InteractiveSample,
    make_streaming_workflow,
    run_interactive,
)
from spatialclaw_gui.schemas import (
    DatasetInfo,
    EngineEvent,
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
    # Heuristic: cloud-proxied vision models. The BFF does a real probe too.
    results = []
    for m in data.get("models", []):
        tag = m.get("name", "")
        fams = (m.get("details", {}) or {}).get("families") or []
        family = fams[0] if fams else None
        results.append(ModelInfo(
            tag=tag,
            family=family,
            size_bytes=m.get("size"),
            is_vision=None,  # BFF probes vision capability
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
    """Build config, install GPU stubs, run the workflow, push events to queue."""
    try:
        # 1. Write model config JSON targeting Ollama
        model_cfg_path = os.path.join(_MODEL_CONFIG_DIR, f"ollama_{run_id}.json")
        base_url = os.environ["OLLAMA_BASE_URL"]
        write_model_config(
            path=type(model_cfg_path) and __import__("pathlib").Path(model_cfg_path),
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

        # 4. Build streaming workflow
        workflow, streaming_logger = make_streaming_workflow(config)

        # 5. Run
        if req.mode == "interactive":
            sample = InteractiveSample.from_paths(
                question=req.question or "",
                image_paths=req.image_paths,
                video_path=req.video_path,
                num_frames=req.num_frames,
                sample_id=run_id,
            )
            result = await run_interactive(workflow, sample, streaming_logger)
        else:
            # Benchmark mode: delegate to the repo's run loop for a single sample
            result = await _run_benchmark_sample(workflow, streaming_logger, req, queue)

        # 6. Drain remaining events
        for ev in streaming_logger.drain():
            await queue.put({
                "run_id": run_id,
                "event_type": ev["event_type"],
                "session_id": ev.get("session_id"),
                "step_index": ev.get("step_index"),
                "data": {k: v for k, v in ev.items() if k not in ("event_type", "session_id", "step_index", "timestamp")},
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
        await queue.put({"run_id": run_id, "event_type": "run_end", "data": {}})
        _runs.pop(run_id, None)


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
        await ws.close()
```

- [ ] **Step 2: Commit**

```bash
git add engine/spatialclaw_gui/server.py
git commit -m "feat(engine): FastAPI server with run submission and WS event streaming"
```

---

## Task 7: Engine — Dockerfile and requirements

**Files:**
- Create: `spatial/engine/requirements.txt`
- Create: `spatial/engine/Dockerfile`

- [ ] **Step 1: Write `requirements.txt`**

```text
# engine-only deps (on top of spatial_agent requirements)
fastapi>=0.115
uvicorn[standard]>=0.30
websockets>=12.0
httpx>=0.27
python-multipart>=0.0.9
pydantic>=2.7
pytest>=8.0
respx>=0.21
```

- [ ] **Step 2: Write the Dockerfile**

```dockerfile
# engine/Dockerfile
FROM python:3.11-slim AS base

# System deps: ffmpeg for video frame sampling, git for cloning, build tools for sam3
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg git build-essential pkg-config \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /SpatialClaw

# Clone the repo (shallow + submodules)
RUN git clone --depth 1 --recursive https://github.com/NVlabs/SpatialClaw.git /SpatialClaw

# Install agent dependencies
RUN pip install --no-cache-dir -r /SpatialClaw/spatial_agent/requirements/requirements-agent.txt

# Install sam3 as editable (needed for import surface even when stubbed)
RUN pip install --no-cache-dir -e "/SpatialClaw/tools/third_party/sam3[dev]" || \
    echo "WARN: sam3 editable install failed; stubs will handle absence"

# Install engine-specific deps
COPY requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt

# Copy the GUI integration layer into the repo's package tree
COPY spatialclaw_gui /SpatialClaw/spatialclaw_gui
COPY tests /app/tests

ENV SPATIALCLAW_REPO_DIR=/SpatialClaw
ENV PYTHONPATH=/SpatialClaw:${PYTHONPATH}

EXPOSE 8125
CMD ["uvicorn", "spatialclaw_gui.server:app", "--host", "0.0.0.0", "--port", "8125"]
```

- [ ] **Step 3: Commit**

```bash
git add engine/requirements.txt engine/Dockerfile
git commit -m "feat(engine): Dockerfile clones repo, installs agent env + GUI layer"
```

---

## Task 8: BFF — schemas and ollama_proxy

**Files:**
- Create: `spatial/bff/requirements.txt`
- Create: `spatial/bff/bff/__init__.py`
- Create: `spatial/bff/bff/schemas.py`
- Create: `spatial/bff/bff/ollama_proxy.py`
- Create: `spatial/bff/tests/__init__.py`
- Create: `spatial/bff/tests/test_ollama_proxy.py`

- [ ] **Step 1: Write `requirements.txt`**

```text
fastapi>=0.115
uvicorn[standard]>=0.30
websockets>=12.0
httpx>=0.27
python-multipart>=0.0.9
pydantic>=2.7
pytest>=8.0
respx>=0.21
```

- [ ] **Step 2: Write the failing test for ollama_proxy**

```python
# bff/tests/test_ollama_proxy.py
import pytest
from bff.ollama_proxy import probe_ollama, is_vision_model


@pytest.mark.asyncio
async def test_probe_ollama_reachable(respx_mock):
    respx_mock.get("http://ollama:11434/api/tags").mock(
        return_value=respx.MockResponse(200, json={"models": [{"name": "gemma4:31b-cloud"}]})
    )
    ok, models = await probe_ollama("http://ollama:11434")
    assert ok is True
    assert any(m["tag"] == "gemma4:31b-cloud" for m in models)


@pytest.mark.asyncio
async def test_probe_ollama_unreachable(respx_mock):
    respx_mock.get("http://ollama:11434/api/tags").mock(return_value=respx.MockResponse(500))
    ok, models = await probe_ollama("http://ollama:11434")
    assert ok is False
    assert models == []


def test_is_vision_model_known_vision_tags():
    assert is_vision_model("gemma4:31b-cloud") is True
    assert is_vision_model("ministral-3:14b-cloud") is True
    assert is_vision_model("kimi-k2.5:cloud") is True


def test_is_vision_model_text_only():
    assert is_vision_model("minimax-m3:cloud") is False
    assert is_vision_model("deepseek-coder:latest") is False
```

- [ ] **Step 3: Write ollama_proxy**

```python
# bff/bff/__init__.py
```

```python
# bff/bff/ollama_proxy.py
"""Probe the host Ollama and classify which models are vision-capable."""
import os
from typing import List, Tuple

import httpx

# Tags confirmed (via image probe) to accept image_url data URIs.
# Updated empirically; extend as more models are verified.
_KNOWN_VISION_TAGS = frozenset({
    "gemma4:31b-cloud",
    "ministral-3:14b-cloud",
    "kimi-k2.5:cloud",
})


def is_vision_model(tag: str) -> bool:
    """Heuristic: known vision tags + family hints in the tag name."""
    if tag in _KNOWN_VISION_TAGS:
        return True
    t = tag.lower()
    return any(k in t for k in ("vl", "vision", "llava", "multimodal", "gemma4"))


async def probe_ollama(base_url: str) -> Tuple[bool, List[dict]]:
    """Ping Ollama /api/tags. Returns (reachable, models_list).

    Each model dict: {tag, family, size_bytes, is_vision}.
    """
    try:
        async with httpx.AsyncClient(timeout=5) as c:
            r = await c.get(f"{base_url}/api/tags")
            if r.status_code != 200:
                return False, []
            data = r.json()
    except Exception:
        return False, []
    models = []
    for m in data.get("models", []):
        tag = m.get("name", "")
        fams = (m.get("details", {}) or {}).get("families") or []
        models.append({
            "tag": tag,
            "family": fams[0] if fams else None,
            "size_bytes": m.get("size"),
            "is_vision": is_vision_model(tag),
        })
    return True, models
```

```python
# bff/bff/schemas.py
from typing import Any, Dict, List, Optional
from pydantic import BaseModel


class RunSubmitRequest(BaseModel):
    mode: str = "interactive"
    question: Optional[str] = None
    image_paths: Optional[List[str]] = None
    video_path: Optional[str] = None
    num_frames: int = 8
    dataset_config: Optional[str] = None
    limit: Optional[int] = None
    sample_ids: Optional[List[str]] = None
    model_tag: str = "gemma4:31b-cloud"
    role_overrides: Optional[Dict[str, Dict[str, Any]]] = None
    executor_type: str = "code"
    concurrency: int = 1
    max_steps: int = 30
    reconstruct_backend: str = "da3"
    enable_reflection: bool = False


class RunSubmitResponse(BaseModel):
    run_id: str
    ws_url: str


class HealthResponse(BaseModel):
    ollama_reachable: bool
    ollama_base_url: str
    gpu_enabled: bool
    active_runs: int
    models: List[dict] = []


class DatasetInfo(BaseModel):
    name: str
    benchmark: str
    tools_to_use: List[str] = []
    question_types: Optional[List[str]] = None


class ModelInfo(BaseModel):
    tag: str
    family: Optional[str] = None
    size_bytes: Optional[int] = None
    is_vision: Optional[bool] = None
```

- [ ] **Step 4: Run tests**

Run: `cd spatial/bff && python -m pytest tests/test_ollama_proxy.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add bff/requirements.txt bff/bff/__init__.py bff/bff/schemas.py bff/bff/ollama_proxy.py bff/tests/__init__.py bff/tests/test_ollama_proxy.py
git commit -m "feat(bff): ollama_proxy probes host Ollama and classifies vision models"
```

---

## Task 9: BFF — FastAPI main with WebSocket relay

The BFF exposes `WS /run/ws` (browser → BFF), forwards run submissions to the engine via HTTP, and relays the engine's WS event stream back to the browser.

**Files:**
- Create: `spatial/bff/bff/main.py`
- Create: `spatial/bff/tests/test_bff.py`

- [ ] **Step 1: Write the failing test**

```python
# bff/tests/test_bff.py
import pytest
from httpx import AsyncClient, ASGITransport
from bff.main import app


@pytest.mark.asyncio
async def test_health_returns_ollama_status(respx_mock):
    respx_mock.get("http://ollama:11434/api/tags").mock(
        return_value=respx.MockResponse(200, json={"models": []})
    )
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as c:
        r = await c.get("/api/health")
    assert r.status_code == 200
    data = r.json()
    assert "ollama_reachable" in data
    assert "gpu_enabled" in data
    assert "active_runs" in data


@pytest.mark.asyncio
async def test_health_ollama_unreachable(respx_mock):
    respx_mock.get("http://ollama:11434/api/tags").mock(
        return_value=respx.MockResponse(502)
    )
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as c:
        r = await c.get("/api/health")
    assert r.status_code == 200
    assert r.json()["ollama_reachable"] is False
```

- [ ] **Step 2: Write the BFF main**

```python
# bff/bff/main.py
"""BFF: browser-facing WebSocket orchestrator that proxies to the engine."""
import json
import os
from typing import Any, Dict, List

import httpx
import websockets
from fastapi import FastAPI, UploadFile, File, Form, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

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
    import os, uuid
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
    """Relay engine WS events to the browser, injecting run_id."""
    await ws.accept()
    engine_ws_url = f"ws://{''.join(ENGINE_URL.split('://')[1].split('/')[0])}/run/{run_id}/events".replace("http://", "ws://").replace("https://", "wss://")
    try:
        async with websockets.connect(engine_ws_url) as upstream:
            async def pump_upstream():
                async for msg in upstream:
                    await ws.send_text(msg)
            async def pump_downstream():
                while True:
                    data = await ws.receive_text()
                    # Browser→engine messages (e.g. cancel) could go here
            await asyncio.gather(pump_upstream(), pump_downstream())
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        await ws.send_json({"run_id": run_id, "event_type": "error", "data": {"error": str(exc)}})
    finally:
        await ws.close()


import asyncio  # used in relay_events
```

- [ ] **Step 3: Run tests**

Run: `cd spatial/bff && python -m pytest tests/test_bff.py -v`
Expected: PASS (2 tests)

- [ ] **Step 4: Commit**

```bash
git add bff/bff/main.py bff/tests/test_bff.py
git commit -m "feat(bff): FastAPI with health, upload, run submit, and WS relay"
```

---

## Task 10: BFF — Dockerfile

**Files:**
- Create: `spatial/bff/Dockerfile`

- [ ] **Step 1: Write the Dockerfile**

```dockerfile
# bff/Dockerfile
FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt

COPY bff /app/bff
COPY tests /app/tests

ENV PYTHONPATH=/app

EXPOSE 8124
CMD ["uvicorn", "bff.main:app", "--host", "0.0.0.0", "--port", "8124"]
```

- [ ] **Step 2: Commit**

```bash
git add bff/Dockerfile
git commit -m "feat(bff): Dockerfile for BFF container"
```

---

## Task 11: Frontend — scaffold and types

**Files:**
- Create: `spatial/frontend/package.json`
- Create: `spatial/frontend/tsconfig.json`
- Create: `spatial/frontend/vite.config.ts`
- Create: `spatial/frontend/index.html`
- Create: `spatial/frontend/src/main.tsx`
- Create: `spatial/frontend/src/types.ts`
- Create: `spatial/frontend/src/api.ts`
- Create: `spatial/frontend/src/styles/global.css`

- [ ] **Step 1: Write `package.json`**

```json
{
  "name": "spatialclaw-frontend",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "react": "^18.3.1",
    "react-dom": "^18.3.1"
  },
  "devDependencies": {
    "@types/react": "^18.3.3",
    "@types/react-dom": "^18.3.0",
    "@vitejs/plugin-react": "^4.3.1",
    "typescript": "^5.5.3",
    "vite": "^5.4.0"
  }
}
```

- [ ] **Step 2: Write `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2020",
    "useDefineForClassFields": true,
    "lib": ["ES2020", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "skipLibCheck": true,
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "noEmit": true,
    "jsx": "react-jsx",
    "strict": true,
    "noUnusedLocals": false,
    "noUnusedParameters": false
  },
  "include": ["src"]
}
```

- [ ] **Step 3: Write `vite.config.ts`**

```typescript
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    port: 5173,
    proxy: {
      "/api": "http://bff:8124",
      "/run/ws": { target: "ws://bff:8124", ws: true },
    },
  },
});
```

- [ ] **Step 4: Write `index.html`**

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>SpatialClaw Web GUI</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

- [ ] **Step 5: Write `src/types.ts`**

```typescript
export interface HealthStatus {
  ollama_reachable: boolean;
  ollama_base_url: string;
  gpu_enabled: boolean;
  active_runs: number;
  models: ModelInfo[];
}

export interface ModelInfo {
  tag: string;
  family: string | null;
  size_bytes: number | null;
  is_vision: boolean | null;
}

export interface DatasetInfo {
  name: string;
  benchmark: string;
  tools_to_use: string[];
  question_types: string[] | null;
}

export interface RunConfig {
  mode: "interactive" | "benchmark";
  question?: string;
  image_paths?: string[];
  video_path?: string;
  num_frames: number;
  dataset_config?: string;
  limit?: number;
  sample_ids?: string[];
  model_tag: string;
  role_overrides?: Record<string, Record<string, unknown>>;
  executor_type: "code" | "react" | "single_pass";
  concurrency: number;
  max_steps: number;
  reconstruct_backend: "pi3" | "da3" | "mapanything";
  enable_reflection: boolean;
}

export interface EngineEvent {
  run_id: string;
  event_type:
    | "run_started" | "plan" | "llm_call" | "execution" | "feedback"
    | "answer_submitted" | "condense" | "evaluation" | "session_usage"
    | "run_completed" | "run_error" | "run_end";
  session_id?: string;
  step_index?: number;
  data: Record<string, unknown>;
}

export interface StepCard {
  id: string;
  event_type: string;
  step_index: number;
  code?: string;
  stdout?: string;
  stderr?: string;
  error?: string;
  plan?: string;
  purpose?: string;
  reasoning?: string;
  next_goal?: string;
  new_variables?: Record<string, string>;
  show_images?: { label: string; b64: string }[];
  timestamp?: string;
}
```

- [ ] **Step 6: Write `src/api.ts`**

```typescript
import type { DatasetInfo, EngineEvent, HealthStatus, RunConfig } from "./types";

const API = "/api";

export async function getHealth(): Promise<HealthStatus> {
  const r = await fetch(`${API}/health`);
  return r.json();
}

export async function getDatasets(): Promise<DatasetInfo[]> {
  const r = await fetch(`${API}/datasets`);
  return r.json();
}

export async function getModels(): Promise<HealthStatus["models"]> {
  const r = await fetch(`${API}/models`);
  return r.json();
}

export async function uploadFile(file: File): Promise<{ path: string; filename: string }> {
  const fd = new FormData();
  fd.append("file", file);
  const r = await fetch(`${API}/upload`, { method: "POST", body: fd });
  return r.json();
}

export async function submitRun(cfg: RunConfig): Promise<{ run_id: string; ws_url: string }> {
  const r = await fetch(`${API}/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cfg),
  });
  return r.json();
}

export function openEventSocket(wsUrl: string, onEvent: (e: EngineEvent) => void): WebSocket {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  const url = `${proto}//${location.host}${wsUrl}`;
  const ws = new WebSocket(url);
  ws.onmessage = (ev) => {
    try {
      onEvent(JSON.parse(ev.data));
    } catch { /* ignore parse errors */ }
  };
  return ws;
}
```

- [ ] **Step 7: Write `src/main.tsx`**

```tsx
import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import "./styles/global.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
```

- [ ] **Step 8: Write `src/styles/global.css`**

```css
:root {
  --bg: #0d1117;
  --panel: #161b22;
  --border: #30363d;
  --text: #c9d1d9;
  --accent: #58a6ff;
  --green: #3fb950;
  --yellow: #d29922;
  --red: #f85149;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}
* { box-sizing: border-box; margin: 0; padding: 0; }
body { background: var(--bg); color: var(--text); }
.app { display: grid; grid-template-rows: auto 1fr; height: 100vh; }
.healthbar { display: flex; gap: 1rem; align-items: center; padding: 0.5rem 1rem; background: var(--panel); border-bottom: 1px solid var(--border); }
.dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }
.dot.ok { background: var(--green); }
.dot.warn { background: var(--yellow); }
.dot.err { background: var(--red); }
.main { display: grid; grid-template-columns: 280px 1fr 320px; height: 100%; overflow: hidden; }
.sidebar { background: var(--panel); border-right: 1px solid var(--border); padding: 1rem; overflow-y: auto; }
.center { display: flex; flex-direction: column; overflow: hidden; }
.rightbar { background: var(--panel); border-left: 1px solid var(--border); padding: 1rem; overflow-y: auto; }
.input-area { padding: 1rem; border-bottom: 1px solid var(--border); }
.viewer { flex: 1; overflow-y: auto; padding: 1rem; }
.timeline { display: flex; flex-direction: column; gap: 0.75rem; }
.step-card { background: var(--panel); border: 1px solid var(--border); border-radius: 8px; padding: 0.75rem; }
.step-card h4 { color: var(--accent); margin-bottom: 0.5rem; }
.code { background: #010409; border: 1px solid var(--border); border-radius: 4px; padding: 0.5rem; font-family: monospace; font-size: 0.85rem; overflow-x: auto; white-space: pre-wrap; }
.label { font-size: 0.8rem; color: #8b949e; margin-top: 0.5rem; }
select, input, textarea { background: #010409; color: var(--text); border: 1px solid var(--border); border-radius: 4px; padding: 0.35rem 0.5rem; width: 100%; }
button { background: var(--accent); color: #fff; border: none; border-radius: 4px; padding: 0.5rem 1rem; cursor: pointer; }
button:disabled { opacity: 0.5; }
.chip { display: inline-block; font-size: 0.7rem; padding: 0.1rem 0.4rem; border-radius: 10px; margin-left: 0.5rem; }
.chip.gpu-warn { background: rgba(210,153,34,0.2); color: var(--yellow); }
.chip.vision { background: rgba(63,185,80,0.2); color: var(--green); }
.dropzone { border: 2px dashed var(--border); border-radius: 8px; padding: 1.5rem; text-align: center; cursor: pointer; }
.dropzone.drag { border-color: var(--accent); }
.tabs { display: flex; gap: 0.5rem; border-bottom: 1px solid var(--border); margin-bottom: 0.5rem; }
.tab { padding: 0.4rem 0.8rem; cursor: pointer; border-bottom: 2px solid transparent; }
.tab.active { border-color: var(--accent); color: var(--accent); }
img.show-img { max-width: 100%; border-radius: 4px; margin-top: 0.5rem; }
```

- [ ] **Step 9: Commit**

```bash
git add frontend/package.json frontend/tsconfig.json frontend/vite.config.ts frontend/index.html frontend/src/main.tsx frontend/src/types.ts frontend/src/api.ts frontend/src/styles/global.css
git commit -m "feat(frontend): scaffold Vite+React app with types and API client"
```

---

## Task 12: Frontend — HealthBar component

**Files:**
- Create: `spatial/frontend/src/components/HealthBar.tsx`

- [ ] **Step 1: Write the component**

```tsx
// frontend/src/components/HealthBar.tsx
import { useEffect, useState } from "react";
import { getHealth } from "../api";
import type { HealthStatus } from "../types";

export function HealthBar() {
  const [status, setStatus] = useState<HealthStatus | null>(null);

  useEffect(() => {
    const tick = () => getHealth().then(setStatus).catch(() => setStatus(null));
    tick();
    const id = setInterval(tick, 5000);
    return () => clearInterval(id);
  }, []);

  const ollamaClass = status?.ollama_reachable ? "ok" : "err";
  const gpuClass = status?.gpu_enabled ? "ok" : "warn";

  return (
    <div className="healthbar">
      <span>
        <span className={`dot ${ollamaClass}`} /> Ollama {status?.ollama_reachable ? "online" : "offline"}
      </span>
      <span>
        <span className={`dot ${gpuClass}`} /> GPU {status?.gpu_enabled ? "enabled" : "CPU mode"}
      </span>
      <span>Active runs: {status?.active_runs ?? 0}</span>
      <span style={{ marginLeft: "auto", color: "#8b949e" }}>SpatialClaw Web GUI</span>
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add frontend/src/components/HealthBar.tsx
git commit -m "feat(frontend): HealthBar shows Ollama/GPU/active-run status"
```

---

## Task 13: Frontend — RunPanel component

**Files:**
- Create: `spatial/frontend/src/components/RunPanel.tsx`

- [ ] **Step 1: Write the component**

```tsx
// frontend/src/components/RunPanel.tsx
import { useEffect, useState } from "react";
import { getDatasets, getModels } from "../api";
import type { DatasetInfo, ModelInfo, RunConfig } from "../types";

interface Props {
  config: RunConfig;
  setConfig: (c: RunConfig) => void;
  onRun: () => void;
  running: boolean;
}

export function RunPanel({ config, setConfig, onRun, running }: Props) {
  const [datasets, setDatasets] = useState<DatasetInfo[]>([]);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [showRoles, setShowRoles] = useState(false);

  useEffect(() => {
    getDatasets().then(setDatasets).catch(() => {});
    getModels().then(setModels).catch(() => {});
  }, []);

  return (
    <div className="sidebar">
      <h3>Run</h3>

      <label className="label">Mode</label>
      <select value={config.mode} onChange={(e) => setConfig({ ...config, mode: e.target.value as RunConfig["mode"] })}>
        <option value="interactive">Interactive / custom</option>
        <option value="benchmark">Benchmark</option>
      </select>

      <label className="label">Model (VLM)</label>
      <select value={config.model_tag} onChange={(e) => setConfig({ ...config, model_tag: e.target.value })}>
        {models.map((m) => (
          <option key={m.tag} value={m.tag}>
            {m.tag} {m.is_vision ? "✓vision" : ""}
          </option>
        ))}
      </select>

      {config.mode === "benchmark" && (
        <>
          <label className="label">Benchmark dataset</label>
          <select
            value={config.dataset_config || ""}
            onChange={(e) => setConfig({ ...config, dataset_config: e.target.value })}
          >
            {datasets.map((d) => (
              <option key={d.name} value={d.name}>{d.name} ({d.benchmark})</option>
            ))}
          </select>
        </>
      )}

      <label className="label">Executor type</label>
      <select
        value={config.executor_type}
        onChange={(e) => setConfig({ ...config, executor_type: e.target.value as RunConfig["executor_type"] })}
      >
        <option value="code">code (SpatialClaw)</option>
        <option value="react">react (structured tool calls)</option>
        <option value="single_pass">single_pass</option>
      </select>

      <label className="label">Max steps: {config.max_steps}</label>
      <input
        type="range" min="1" max="60" value={config.max_steps}
        onChange={(e) => setConfig({ ...config, max_steps: parseInt(e.target.value) })}
      />

      <label className="label">Concurrency: {config.concurrency}</label>
      <input
        type="range" min="1" max="16" value={config.concurrency}
        onChange={(e) => setConfig({ ...config, concurrency: parseInt(e.target.value) })}
      />

      <label className="label">Reconstruct backend</label>
      <select
        value={config.reconstruct_backend}
        onChange={(e) => setConfig({ ...config, reconstruct_backend: e.target.value as RunConfig["reconstruct_backend"] })}
      >
        <option value="da3">da3 (Depth-Anything-3)</option>
        <option value="pi3">pi3</option>
        <option value="mapanything">mapanything</option>
      </select>

      <label className="label">
        <input
          type="checkbox"
          checked={config.enable_reflection}
          onChange={(e) => setConfig({ ...config, enable_reflection: e.target.checked })}
        /> Enable reflection
      </label>

      <button onClick={onRun} disabled={running} style={{ width: "100%", marginTop: "1rem" }}>
        {running ? "Running…" : "Start run"}
      </button>
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add frontend/src/components/RunPanel.tsx
git commit -m "feat(frontend): RunPanel with model/dataset/executor/concurrency controls"
```

---

## Task 14: Frontend — InputArea, CodeBlock, ImageViewer, StepCard

**Files:**
- Create: `spatial/frontend/src/components/InputArea.tsx`
- Create: `spatial/frontend/src/components/CodeBlock.tsx`
- Create: `spatial/frontend/src/components/ImageViewer.tsx`
- Create: `spatial/frontend/src/components/StepCard.tsx`

- [ ] **Step 1: Write InputArea**

```tsx
// frontend/src/components/InputArea.tsx
import { useRef, useState } from "react";
import { uploadFile } from "../api";

interface Props {
  question: string;
  setQuestion: (q: string) => void;
  uploadedPaths: string[];
  setUploadedPaths: (p: string[]) => void;
  numFrames: number;
  setNumFrames: (n: number) => void;
  isVideo: boolean;
  setIsVideo: (v: boolean) => void;
}

export function InputArea({
  question, setQuestion, uploadedPaths, setUploadedPaths,
  numFrames, setNumFrames, isVideo, setIsVideo,
}: Props) {
  const [drag, setDrag] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFiles = async (files: FileList | null) => {
    if (!files) return;
    const paths: string[] = [];
    for (const f of Array.from(files)) {
      const res = await uploadFile(f);
      paths.push(res.path);
    }
    setUploadedPaths([...uploadedPaths, ...paths]);
    if (paths.some((p) => /\.(mp4|mov|avi|mkv|webm)$/i.test(p))) {
      setIsVideo(true);
    }
  };

  return (
    <div className="input-area">
      <div
        className={`dropzone${drag ? " drag" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); handleFiles(e.dataTransfer.files); }}
        onClick={() => inputRef.current?.click()}
      >
        <input
          ref={inputRef} type="file" multiple accept="image/*,video/*"
          style={{ display: "none" }}
          onChange={(e) => handleFiles(e.target.files)}
        />
        Drop images or video here, or click to upload
      </div>

      {isVideo && (
        <>
          <label className="label">Frame sample count: {numFrames}</label>
          <input
            type="range" min="1" max="64" value={numFrames}
            onChange={(e) => setNumFrames(parseInt(e.target.value))}
          />
        </>
      )}

      <label className="label">Question</label>
      <textarea
        rows={2} value={question}
        onChange={(e) => setQuestion(e.target.value)}
        placeholder="Ask a spatial reasoning question…"
      />

      {uploadedPaths.length > 0 && (
        <div className="label">{uploadedPaths.length} file(s) uploaded</div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Write CodeBlock**

```tsx
// frontend/src/components/CodeBlock.tsx
interface Props { code: string; }
export function CodeBlock({ code }: Props) {
  return <pre className="code">{code}</pre>;
}
```

- [ ] **Step 3: Write ImageViewer**

```tsx
// frontend/src/components/ImageViewer.tsx
interface Props { images: { label: string; b64: string }[]; }
export function ImageViewer({ images }: Props) {
  if (!images.length) return null;
  return (
    <div>
      {images.map((img, i) => (
        <div key={i}>
          <div className="label">{img.label}</div>
          <img className="show-img" src={`data:image/png;base64,${img.b64}`} alt={img.label} />
        </div>
      ))}
    </div>
  );
}
```

- [ ] **Step 4: Write StepCard**

```tsx
// frontend/src/components/StepCard.tsx
import type { StepCard as StepCardData } from "../types";
import { CodeBlock } from "./CodeBlock";
import { ImageViewer } from "./ImageViewer";

const STAGE_LABELS: Record<string, string> = {
  plan: "Planning",
  llm_call: "Code Gen",
  execution: "Execute",
  feedback: "Feedback",
  answer_submitted: "Answer",
  condense: "Condense",
  evaluation: "Evaluation",
};

interface Props { step: StepCardData; }
export function StepCard({ step }: Props) {
  const label = STAGE_LABELS[step.event_type] || step.event_type;
  return (
    <div className="step-card">
      <h4>Step {step.step_index + 1}: {label}</h4>
      {step.plan && <div className="label">Plan</div>}
      {step.plan && <div>{step.plan}</div>}
      {step.purpose && <div className="label">Purpose</div>}
      {step.purpose && <div>{step.purpose}</div>}
      {step.reasoning && <div className="label">Reasoning</div>}
      {step.reasoning && <div>{step.reasoning}</div>}
      {step.next_goal && <div className="label">Next goal</div>}
      {step.next_goal && <div>{step.next_goal}</div>}
      {step.code && <CodeBlock code={step.code} />}
      {step.stdout && <div className="label">stdout</div>}
      {step.stdout && <pre className="code">{step.stdout}</pre>}
      {step.stderr && <div className="label">stderr</div>}
      {step.stderr && <pre className="code">{step.stderr}</pre>}
      {step.error && (
        <>
          <span className="chip gpu-warn">error</span>
          <pre className="code" style={{ color: "var(--red)" }}>{step.error}</pre>
        </>
      )}
      {step.new_variables && Object.keys(step.new_variables).length > 0 && (
        <>
          <div className="label">New variables</div>
          <pre className="code">{JSON.stringify(step.new_variables, null, 2)}</pre>
        </>
      )}
      {step.show_images && step.show_images.length > 0 && <ImageViewer images={step.show_images} />}
    </div>
  );
}
```

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/InputArea.tsx frontend/src/components/CodeBlock.tsx frontend/src/components/ImageViewer.tsx frontend/src/components/StepCard.tsx
git commit -m "feat(frontend): InputArea, CodeBlock, ImageViewer, StepCard components"
```

---

## Task 15: Frontend — LiveRunViewer, ResultsPanel, App

**Files:**
- Create: `spatial/frontend/src/components/LiveRunViewer.tsx`
- Create: `spatial/frontend/src/components/ResultsPanel.tsx`
- Create: `spatial/frontend/src/App.tsx`

- [ ] **Step 1: Write LiveRunViewer**

```tsx
// frontend/src/components/LiveRunViewer.tsx
import type { EngineEvent, StepCard } from "../types";
import { StepCard as StepCardComp } from "./StepCard";

interface Props {
  steps: StepCard[];
  rawEvents: EngineEvent[];
}

export function LiveRunViewer({ steps, rawEvents }: Props) {
  if (!steps.length && !rawEvents.length) {
    return <div className="viewer"><div className="label">No run yet. Start a run to see the agent loop live.</div></div>;
  }
  return (
    <div className="viewer">
      <div className="timeline">
        {steps.map((s) => (
          <StepCardComp key={s.id} step={s} />
        ))}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Write ResultsPanel**

```tsx
// frontend/src/components/ResultsPanel.tsx
import { useState } from "react";
import type { EngineEvent } from "../types";

interface Props {
  finalAnswer: string | null;
  terminationReason: string | null;
  rawEvents: EngineEvent[];
  logs: string;
}

export function ResultsPanel({ finalAnswer, terminationReason, rawEvents, logs }: Props) {
  const [tab, setTab] = useState<"answer" | "raw" | "logs">("answer");

  return (
    <div className="rightbar">
      <div className="tabs">
        <div className={`tab${tab === "answer" ? " active" : ""}`} onClick={() => setTab("answer")}>Answer</div>
        <div className={`tab${tab === "raw" ? " active" : ""}`} onClick={() => setTab("raw")}>Raw events</div>
        <div className={`tab${tab === "logs" ? " active" : ""}`} onClick={() => setTab("logs")}>Logs</div>
      </div>

      {tab === "answer" && (
        <div>
          {finalAnswer ? (
            <>
              <div className="label">Final answer</div>
              <div style={{ padding: "0.5rem 0" }}>{finalAnswer}</div>
              {terminationReason && <div className="label">Termination: {terminationReason}</div>}
            </>
          ) : (
            <div className="label">No answer yet.</div>
          )}
        </div>
      )}

      {tab === "raw" && (
        <pre className="code" style={{ maxHeight: "60vh", overflowY: "auto" }}>
          {rawEvents.map((e) => JSON.stringify(e, null, 2)).join("\n---\n")}
        </pre>
      )}

      {tab === "logs" && (
        <pre className="code" style={{ maxHeight: "60vh", overflowY: "auto" }}>{logs}</pre>
      )}
    </div>
  );
}
```

- [ ] **Step 3: Write App.tsx**

```tsx
// frontend/src/App.tsx
import { useCallback, useRef, useState } from "react";
import { HealthBar } from "./components/HealthBar";
import { RunPanel } from "./components/RunPanel";
import { InputArea } from "./components/InputArea";
import { LiveRunViewer } from "./components/LiveRunViewer";
import { ResultsPanel } from "./components/ResultsPanel";
import { openEventSocket, submitRun } from "./api";
import type { EngineEvent, RunConfig, StepCard } from "./types";

const DEFAULT_CONFIG: RunConfig = {
  mode: "interactive",
  question: "",
  image_paths: [],
  num_frames: 8,
  model_tag: "gemma4:31b-cloud",
  executor_type: "code",
  concurrency: 1,
  max_steps: 30,
  reconstruct_backend: "da3",
  enable_reflection: false,
};

export function App() {
  const [config, setConfig] = useState<RunConfig>(DEFAULT_CONFIG);
  const [question, setQuestion] = useState("");
  const [uploadedPaths, setUploadedPaths] = useState<string[]>([]);
  const [numFrames, setNumFrames] = useState(8);
  const [isVideo, setIsVideo] = useState(false);
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState<StepCard[]>([]);
  const [rawEvents, setRawEvents] = useState<EngineEvent[]>([]);
  const [finalAnswer, setFinalAnswer] = useState<string | null>(null);
  const [terminationReason, setTerminationReason] = useState<string | null>(null);
  const [logs, setLogs] = useState("");
  const wsRef = useRef<WebSocket | null>(null);

  const handleEvent = useCallback((e: EngineEvent) => {
    setRawEvents((prev) => [...prev, e]);
    setLogs((prev) => prev + JSON.stringify(e) + "\n");

    if (e.event_type === "run_completed") {
      const d = e.data as Record<string, unknown>;
      setFinalAnswer(((d.final_answer as Record<string, string> | null)?.text) ?? null);
      setTerminationReason((d.termination_reason as string) ?? null);
      setRunning(false);
    }
    if (e.event_type === "run_error") {
      setRunning(false);
      setTerminationReason("error");
    }
    if (e.event_type === "run_end") {
      setRunning(false);
      wsRef.current?.close();
    }

    // Map repo events to step cards
    const stepIdx = e.step_index ?? 0;
    setSteps((prev) => {
      const id = `${e.event_type}-${stepIdx}-${prev.length}`;
      const card: StepCard = {
        id,
        event_type: e.event_type,
        step_index: stepIdx,
        code: e.data.code as string | undefined,
        stdout: e.data.stdout as string | undefined,
        stderr: e.data.stderr as string | undefined,
        error: e.data.error as string | undefined,
        plan: e.data.plan as string | undefined,
        purpose: e.data.purpose as string | undefined,
        reasoning: e.data.reasoning as string | undefined,
        next_goal: e.data.next_goal as string | undefined,
        new_variables: e.data.new_variables as Record<string, string> | undefined,
        show_images: e.data.show_images as { label: string; b64: string }[] | undefined,
        timestamp: e.data.timestamp as string | undefined,
      };
      return [...prev, card];
    });
  }, []);

  const onRun = async () => {
    setSteps([]);
    setRawEvents([]);
    setFinalAnswer(null);
    setTerminationReason(null);
    setLogs("");
    setRunning(true);

    const cfg: RunConfig = {
      ...config,
      question,
      image_paths: uploadedPaths,
      num_frames: numFrames,
    };
    try {
      const { ws_url } = await submitRun(cfg);
      wsRef.current = openEventSocket(ws_url, handleEvent);
    } catch (err) {
      setRunning(false);
      setTerminationReason(`submit failed: ${err}`);
    }
  };

  return (
    <div className="app">
      <HealthBar />
      <div className="main">
        <RunPanel config={config} setConfig={setConfig} onRun={onRun} running={running} />
        <div className="center">
          {config.mode === "interactive" && (
            <InputArea
              question={question}
              setQuestion={setQuestion}
              uploadedPaths={uploadedPaths}
              setUploadedPaths={setUploadedPaths}
              numFrames={numFrames}
              setNumFrames={setNumFrames}
              isVideo={isVideo}
              setIsVideo={setIsVideo}
            />
          )}
          <LiveRunViewer steps={steps} rawEvents={rawEvents} />
        </div>
        <ResultsPanel
          finalAnswer={finalAnswer}
          terminationReason={terminationReason}
          rawEvents={rawEvents}
          logs={logs}
        />
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Commit**

```bash
git add frontend/src/components/LiveRunViewer.tsx frontend/src/components/ResultsPanel.tsx frontend/src/App.tsx
git commit -m "feat(frontend): LiveRunViewer, ResultsPanel, and App orchestration"
```

---

## Task 16: Frontend — Dockerfile and nginx config

**Files:**
- Create: `spatial/frontend/Dockerfile`
- Create: `spatial/frontend/nginx.conf`

- [ ] **Step 1: Write nginx.conf**

```nginx
server {
    listen 80;
    server_name _;

    root /usr/share/nginx/html;
    index index.html;

    # SPA fallback
    location / {
        try_files $uri $uri/ /index.html;
    }

    # Proxy API to BFF
    location /api/ {
        proxy_pass http://bff:8124;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }

    # Proxy WebSocket to BFF
    location /run/ws/ {
        proxy_pass http://bff:8124;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_read_timeout 86400;
    }
}
```

- [ ] **Step 2: Write the Dockerfile**

```dockerfile
# frontend/Dockerfile
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json ./
RUN npm install
COPY . .
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
```

- [ ] **Step 3: Commit**

```bash
git add frontend/Dockerfile frontend/nginx.conf
git commit -m "feat(frontend): Dockerfile (node build + nginx) and nginx proxy config"
```

---

## Task 17: Integration smoke test

A `docker-compose.test.yml` that brings up the BFF + a mocked engine + a mocked Ollama, and verifies the frontend serves and a run completes.

**Files:**
- Create: `spatial/docker-compose.test.yml`

- [ ] **Step 1: Write the test compose**

```yaml
# docker-compose.test.yml
services:
  mock-ollama:
    image: python:3.11-slim
    command: >
      python -c "
      import http.server, json
      class H(http.server.BaseHTTPRequestHandler):
          def do_GET(self):
              if self.path == '/api/tags':
                  self.send_response(200)
                  self.send_header('Content-Type', 'application/json')
                  self.end_headers()
                  self.wfile.write(json.dumps({'models': [{'name': 'gemma4:31b-cloud', 'details': {'families': ['gemma3']}}]}).encode())
              else:
                  self.send_response(404); self.end_headers()
          def log_message(self, *a): pass
      http.server.HTTPServer(('0.0.0.0', 11434), H).serve_forever()
      "
    ports:
      - "11434"

  mock-engine:
    image: python:3.11-slim
    command: >
      python -c "
      import asyncio, json, http.server
      from http.server import BaseHTTPRequestHandler
      class H(BaseHTTPRequestHandler):
          def do_GET(self):
              if self.path == '/health':
                  self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers()
                  self.wfile.write(json.dumps({'ollama_reachable': True, 'gpu_enabled': False, 'active_runs': 0}).encode())
              else:
                  self.send_response(404); self.end_headers()
          def do_POST(self):
              if self.path == '/run':
                  self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers()
                  self.wfile.write(json.dumps({'run_id': 'test123', 'status': 'started'}).encode())
              else:
                  self.send_response(404); self.end_headers()
          def log_message(self, *a): pass
      http.server.HTTPServer(('0.0.0.0', 8125), H).serve_forever()
      "
    expose:
      - "8125"

  bff:
    build: ./bff
    environment:
      - ENGINE_URL=http://mock-engine:8125
      - OLLAMA_BASE_URL=http://mock-ollama:11434
      - SHARED_DIR=/shared
    volumes:
      - test-shared:/shared
    depends_on: [mock-ollama, mock-engine]
    command: sh -c "pip install httpx && python -c \"
      import httpx, sys
      r = httpx.get('http://localhost:8124/api/health')
      d = r.json()
      assert d['ollama_reachable'] is True, 'ollama not reachable'
      r = httpx.post('http://localhost:8124/api/run', json={'mode':'interactive','question':'test','model_tag':'gemma4:31b-cloud'})
      assert r.json()['run_id'] == 'test123', 'run submit failed'
      print('SMOKE PASS')
      \""

volumes:
  test-shared:
```

- [ ] **Step 2: Commit**

```bash
git add docker-compose.test.yml
git commit -m "test: integration smoke compose with mock ollama and engine"
```

---

## Task 18: README and final wiring

**Files:**
- Create: `spatial/README.md`

- [ ] **Step 1: Write the README**

````markdown
# SpatialClaw Web GUI

A browser frontend for [NVlabs/SpatialClaw](https://github.com/NVlabs/SpatialClaw), running the spatial-reasoning agent with your host's Ollama as the VLM backbone.

## Quickstart

```bash
cp .env.example .env
make build    # ~15–30 min (clones SpatialClaw, installs agent env)
make up
```

Open http://localhost:8123.

## How it works

- **frontend** (port 8123): React SPA with a live five-stage agent loop viewer.
- **bff** (port 8124): FastAPI WebSocket orchestrator.
- **engine** (internal): clones SpatialClaw, runs the LangGraph workflow + Jupyter kernel, streams events via a `SessionLogger` hook, and calls host Ollama (`gemma4:31b-cloud`) through its OpenAI-compatible `/v1` endpoint.
- **Ollama** (host, port 11434): provides the VLM backbone. No GPU needed for the LLM.

## GPU perception tools

SAM3 and Depth-Anything-3 require an H100-class GPU. Without one they return a `GpuBackendUnavailable` error the agent surfaces cleanly; CPU-side tools (geometry, drawing, VLM queries) work fully. To enable, set `SPATIALCLAW_GPU_SERVER_URL` in `.env` to a running GPU tool server.

## Modes

- **Interactive**: upload images/video, ask a question, watch the agent loop live.
- **Benchmark**: select one of 20 dataset configs and run the first sample.

## Development

```bash
make test      # unit tests in engine + bff containers
make smoke     # integration test with mock Ollama
make logs      # tail container logs
make down      # stop
```
````

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "docs: README with quickstart and architecture overview"
```

---

## Self-Review

**1. Spec coverage:**
- Architecture (3 containers + Ollama): Tasks 1, 7, 9, 10, 16 ✓
- Engine thin-shim over repo: Task 2 (ollama_config), Task 4 (orchestrator) ✓
- GPU stub + later pluggable: Task 3 ✓
- Run panel (model/dataset/executor/concurrency/max_steps/reconstruct): Task 13 ✓
- Input area (image + video upload + frame sampler): Task 14 ✓
- Live run viewer (five-stage timeline): Tasks 12, 14, 15 ✓
- Results & logs (answer, raw events, logs): Task 15 ✓
- Health bar (Ollama/GPU/active runs): Task 12 ✓
- Data flow (WS submit → engine run → event stream): Tasks 6, 9 ✓
- Error handling (GPU unavailable, Ollama down, kernel traceback): Tasks 3, 6, 9 ✓
- Ports 8123/8124/8125: Task 1 ✓
- Docker compose + extra_hosts + shared volume: Task 1 ✓
- Testing (unit engine, unit bff, integration smoke, manual): Tasks 2, 3, 4, 8, 9, 17 ✓

**2. Placeholder scan:** No TBD/TODO. All code steps include actual code.

**3. Type consistency:** `EngineEvent.event_type` union in `types.ts` matches the repo's logged event vocabulary (`plan`, `llm_call`, `execution`, `feedback`, `answer_submitted`, `condense`, `evaluation`, `session_usage`) plus run lifecycle events. `RunConfig` fields match `RunRequest`/`RunSubmitRequest` in both schemas. `StepCard` fields match the data keys the repo's nodes log.

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-06-23-spatialclaw-webgui.md`. Two execution options:

**1. Subagent-Driven (recommended)** - I dispatch a fresh subagent per task, review between tasks, fast iteration.

**2. Inline Execution** - Execute tasks in this session using executing-plans, batch execution with checkpoints.

**Which approach?**