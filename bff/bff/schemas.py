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