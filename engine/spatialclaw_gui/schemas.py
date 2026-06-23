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