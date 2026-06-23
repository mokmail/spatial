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