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