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