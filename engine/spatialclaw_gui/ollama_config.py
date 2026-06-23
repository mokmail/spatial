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