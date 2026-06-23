# bff/tests/test_bff.py
import pytest
import respx
from httpx import AsyncClient, ASGITransport
from bff.main import app


@pytest.mark.asyncio
async def test_health_returns_ollama_status(respx_mock):
    respx_mock.get("http://host.docker.internal:11434/api/tags").mock(
        return_value=respx.MockResponse(200, json={"models": []})
    )
    respx_mock.get("http://engine:8125/health").mock(
        return_value=respx.MockResponse(200, json={"ollama_reachable": True, "gpu_enabled": False, "active_runs": 0})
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
    respx_mock.get("http://host.docker.internal:11434/api/tags").mock(
        return_value=respx.MockResponse(502)
    )
    respx_mock.get("http://engine:8125/health").mock(
        return_value=respx.MockResponse(200, json={"ollama_reachable": False, "gpu_enabled": False, "active_runs": 0})
    )
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as c:
        r = await c.get("/api/health")
    assert r.status_code == 200
    assert r.json()["ollama_reachable"] is False