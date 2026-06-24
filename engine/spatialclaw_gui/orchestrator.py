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
import base64
import json
import os
import re
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from PIL import Image


class EventStreamingLogger:
    """Wraps a SessionLogger so every log_step() event is captured and
    immediately forwarded to the async event queue for live streaming.

    Drop-in replacement for SessionLogger: same interface (get_session_dir,
    log_step, save_image). The real SessionLogger still writes trace.jsonl;
    this wrapper additionally pushes each event to the WebSocket queue in
    real-time via the on_event callback.
    """

    def __init__(
        self,
        real_logger,
        on_event: Optional[Callable[[Dict[str, Any]], None]] = None,
    ):
        self._real = real_logger
        self._on_event = on_event
        self._events: List[Dict[str, Any]] = []
        self._lock = threading.Lock()

    def get_session_dir(self, session_id: str) -> str:
        return self._real.get_session_dir(session_id)

    def save_image(self, session_id: str, image, name: str) -> str:
        return self._real.save_image(session_id, image, name)

    def log_step(self, session_id: str, data: Dict[str, Any]) -> None:
        self._real.log_step(session_id, data)
        event = {**data, "session_id": session_id}
        with self._lock:
            self._events.append(event)
        if self._on_event is not None:
            try:
                self._on_event(event)
            except Exception:
                pass  # Non-fatal — event is still in the buffer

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
        print(f"[DEBUG from_paths] image_paths={paths}")
        for p in paths:
            img = Image.open(p).convert("RGB")
            print(f"[DEBUG from_paths] loaded image: {p}, size={img.size}")
            imgs.append(img)
        print(f"[DEBUG from_paths] len(imgs)={len(imgs)}")

        if len(imgs) > 1:
            # Multiple images: each is its own group (not video frames)
            print(f"[DEBUG from_paths] len(image_groups)={len([[img] for img in imgs])}")
            return cls(
                sample_id=sample_id,
                question=question,
                images=imgs,
                frame_indices=list(range(len(imgs))),
                image_groups=[[img] for img in imgs],
                frame_indices_groups=[[i] for i in range(len(imgs))],
            )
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


def inject_colorize_tool(workflow) -> None:
    """Inject ClassColorizer into the workflow's code execution namespace.

    Adds 'ClassColorizer' to the global namespace of the Jupyter kernel so
    the agent can use it without an explicit import.
    """
    try:
        from spatialclaw_gui.colorize import ClassColorizer
        # Attempt to inject into the kernel's user namespace
        if hasattr(workflow, "executor") and hasattr(workflow.executor, "interpreter"):
            ns = workflow.executor.interpreter.user_ns
            ns["ClassColorizer"] = ClassColorizer
        elif hasattr(workflow, "_kernel") and hasattr(workflow._kernel, "user_ns"):
            workflow._kernel.user_ns["ClassColorizer"] = ClassColorizer
    except Exception:
        pass  # Non-fatal — agent can still import manually


def register_vlm_sam3_fallback(workflow) -> None:
    """Register the workflow's VLM as the SAM3 CPU fallback."""
    try:
        from spatialclaw_gui.gpu_stub import set_sam3_vlm
        # Try common locations for the VLM instance
        vlm = None
        if hasattr(workflow, "vlm"):
            vlm = workflow.vlm
        elif hasattr(workflow, "executor") and hasattr(workflow.executor, "vlm"):
            vlm = workflow.executor.vlm
        if vlm is not None:
            set_sam3_vlm(vlm)
    except Exception:
        pass  # Non-fatal


def _parse_show_images(stdout: str) -> List[Dict[str, str]]:
    """Parse [SHOW:...] JSON markers from stdout and base64-encode the images.

    The agent's show() function prints lines like:
      [SHOW:{"show_id":"...","label":"...","num_images":1,"paths":["/path/to/img.png"]}]
    This function reads each referenced file from disk and returns [{label, b64}].
    """
    if not stdout:
        return []
    images: List[Dict[str, str]] = []
    for line in stdout.splitlines():
        line = line.strip()
        if not line.startswith("[SHOW:"):
            continue
        try:
            payload = json.loads(line[6:-1])
            paths = payload.get("paths", [])
            label = payload.get("label", "") or ""
            for i, path in enumerate(paths):
                p = Path(path)
                if p.is_file():
                    b64 = base64.b64encode(p.read_bytes()).decode("ascii")
                    img_label = label if label else f"show_{i}"
                    images.append({"label": img_label, "b64": b64})
        except Exception:
            pass
    return images


def _make_queue_pusher(
    queue: asyncio.Queue,
    run_id: str,
) -> Callable[[Dict[str, Any]], None]:
    """Create a thread-safe callback that pushes events to the async queue.

    Uses call_soon_threadsafe so it can be called from any thread (e.g.
    the Jupyter kernel thread inside log_step).
    """
    try:
        loop = asyncio.get_event_loop()
    except RuntimeError:
        loop = None

    def _push(event: Dict[str, Any]) -> None:
        data = {k: v for k, v in event.items() if k not in ("event_type", "session_id", "step_index", "timestamp")}
        # Parse [SHOW:...] markers from stdout and inject base64 images
        stdout = data.get("stdout")
        if isinstance(stdout, str):
            show_images = _parse_show_images(stdout)
            if show_images:
                data["show_images"] = show_images
        formatted = {
            "run_id": run_id,
            "event_type": event.get("event_type", "step"),
            "session_id": event.get("session_id"),
            "step_index": event.get("step_index"),
            "data": data,
        }
        if loop is not None and loop.is_running():
            loop.call_soon_threadsafe(queue.put_nowait, formatted)
        else:
            # Fallback: direct put_nowait (works when on the same thread)
            try:
                queue.put_nowait(formatted)
            except Exception:
                pass

    return _push


def make_streaming_workflow(config, run_id="", queue=None):
    """Build a SpatialAgentWorkflow whose logger captures events for streaming.

    Replaces workflow.logger with an EventStreamingLogger wrapper and returns
    (workflow, streaming_logger). When queue is provided, events are pushed
    live during log_step() — otherwise they're only collected in the buffer.

    Also injects ClassColorizer and registers VLM-based SAM3 fallback.
    """
    from spatial_agent.workflow import SpatialAgentWorkflow
    wf = SpatialAgentWorkflow(config)

    on_event = None
    if queue is not None:
        on_event = _make_queue_pusher(queue, run_id)

    streaming_logger = EventStreamingLogger(wf.logger, on_event=on_event)
    wf.logger = streaming_logger
    inject_colorize_tool(wf)
    register_vlm_sam3_fallback(wf)
    return wf, streaming_logger