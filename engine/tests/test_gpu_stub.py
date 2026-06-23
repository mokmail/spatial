# engine/tests/test_gpu_stub.py
import pytest

from spatialclaw_gui.gpu_stub import GpuBackendUnavailable, install_gpu_stubs, is_gpu_enabled


def test_is_gpu_enabled_false_without_url(monkeypatch):
    monkeypatch.delenv("SPATIALCLAW_GPU_SERVER_URL", raising=False)
    assert is_gpu_enabled() is False


def test_is_gpu_enabled_true_with_url(monkeypatch):
    monkeypatch.setenv("SPATIALCLAW_GPU_SERVER_URL", "http://gpu:8000")
    assert is_gpu_enabled() is True


def test_is_gpu_enabled_empty_string(monkeypatch):
    monkeypatch.setenv("SPATIALCLAW_GPU_SERVER_URL", "  ")
    assert is_gpu_enabled() is False


def test_install_gpu_stubs_patches_reconstruct(monkeypatch):
    """Skipped outside the engine container (spatial_agent not installed)."""
    pytest.importorskip("spatial_agent.tools.reconstruct_tool")
    monkeypatch.delenv("SPATIALCLAW_GPU_SERVER_URL", raising=False)
    import spatial_agent.tools.reconstruct_tool as rt
    install_gpu_stubs()
    with pytest.raises(GpuBackendUnavailable):
        rt.ReconstructTool(backend="da3")


def test_install_gpu_stubs_patches_sam3(monkeypatch):
    """Skipped outside the engine container (spatial_agent not installed)."""
    pytest.importorskip("spatial_agent.tools.sam3_tool")
    monkeypatch.delenv("SPATIALCLAW_GPU_SERVER_URL", raising=False)
    import spatial_agent.tools.sam3_tool as st
    install_gpu_stubs()
    with pytest.raises(GpuBackendUnavailable):
        st.SAM3Tool()


def test_install_gpu_stubs_noop_when_enabled(monkeypatch):
    """When GPU is enabled, install_gpu_stubs should not patch anything."""
    monkeypatch.setenv("SPATIALCLAW_GPU_SERVER_URL", "http://gpu:8000")
    # Should not raise even if spatial_agent is missing
    install_gpu_stubs()