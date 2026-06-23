# engine/spatialclaw_gui/gpu_stub.py
"""Stub GPU-only perception tools when no GPU server is configured.

SpatialClaw's Reconstruct (Depth-Anything-3 / Pi3 / MapAnything) and SAM3
(video segmentation) tools require H100-class GPUs. When
SPATIALCLAW_GPU_SERVER_URL is unset, we patch the tool classes so they
construct successfully (ToolsModule.__init__ instantiates them) but raise
GpuBackendUnavailable when any method is actually called. This lets the
agent loop start, build the system prompt, and proceed with CPU-side tools
(geometry, drawing, vlm.locate/ask_with_thinking). If the agent attempts a
GPU tool, the error is surfaced in the feedback node and the loop continues.
Setting SPATIALCLAW_GPU_SERVER_URL disables the stubs and the real tools
load normally.
"""
import os


class GpuBackendUnavailable(RuntimeError):
    """Raised when a GPU-only tool is invoked without a GPU server configured."""


def is_gpu_enabled() -> bool:
    """True when SPATIALCLAW_GPU_SERVER_URL is set to a non-empty value."""
    return bool(os.getenv("SPATIALCLAW_GPU_SERVER_URL", "").strip())


_MSG = (
    "GPU perception backend is not configured on this host. "
    "Set SPATIALCLAW_GPU_SERVER_URL to a running GPU tool server "
    "(spatial_agent.entrypoints.launch_gpu_server) to enable {tool}. "
    "CPU-side tools (geometry, drawing, vlm queries) remain available."
)


class _StubTool:
    """Base stub: constructs fine, raises on any method call.

    Provides get_prompt_description() as a staticmethod so ToolsModule can
    build the system prompt without crashing (the repo calls it both on
    instances and on the class itself in get_all_prompt_descriptions_static).
    """

    _tool_name = "GPU tool"

    def __init__(self, *args, **kwargs):
        # Accept all constructor args — don't raise. ToolsModule needs
        # the instance to exist so it can call get_prompt_description().
        pass

    @staticmethod
    def get_prompt_description(ablations=None, **kwargs) -> str:
        return "[GPU tool unavailable — no GPU server configured]"

    def __getattr__(self, name):
        # Any method call that isn't __init__ or get_prompt_description
        # raises GpuBackendUnavailable.
        raise GpuBackendUnavailable(_MSG.format(tool=self._tool_name))


class _StubReconstruct(_StubTool):
    _tool_name = "Reconstruct"


class _StubSAM3(_StubTool):
    _tool_name = "SAM3"


def install_gpu_stubs() -> None:
    """Patch ReconstructTool and SAM3Tool with stubs that defer the error.

    The stubs construct successfully (so ToolsModule.__init__ works) but
    raise GpuBackendUnavailable when any tool method is called.

    No-op when is_gpu_enabled() is True.
    """
    if is_gpu_enabled():
        return

    import spatial_agent.tools.reconstruct_tool as rt
    import spatial_agent.tools.sam3_tool as st

    rt.ReconstructTool = _StubReconstruct  # type: ignore[misc]
    st.SAM3Tool = _StubSAM3  # type: ignore[misc]