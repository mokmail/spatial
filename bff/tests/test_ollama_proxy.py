# bff/tests/test_ollama_proxy.py
import pytest
import respx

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