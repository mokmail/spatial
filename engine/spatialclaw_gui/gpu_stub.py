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

SAM3 Enhanced Stub:
  The _StubSAM3 now supports a VLM-based fallback for segment_image_by_text.
  When a VLM is registered via register_sam3_fallback(), the stub delegates
  to the VLM to locate objects by text description, returning approximate
  masks. This enables segmentation visualization even without a GPU.

Setting SPATIALCLAW_GPU_SERVER_URL disables the stubs and the real tools
load normally.
"""
import os
from typing import Any, Callable, Optional

import numpy as np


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


# ---------------------------------------------------------------------------
# SAM3 CPU fallback via VLM
# ---------------------------------------------------------------------------

_sam3_fallback: Optional[Callable] = None


def register_sam3_fallback(fn: Callable) -> None:
    """Register a CPU-side fallback for SAM3 segmentation.

    The callable should have the signature:
        fn(image, prompt: str, label: str) -> np.ndarray | None

    Where:
        image: PIL Image
        prompt: text description of what to segment
        label: class name for the resulting mask
    Returns:
        (H, W) boolean numpy mask, or None if the object was not found.
    """
    global _sam3_fallback
    _sam3_fallback = fn


def make_vlm_sam3_fallback(vlm) -> Callable:
    """Create a SAM3 fallback that uses vlm.locate() to find objects.

    vlm.locate() returns coordinate strings like "(x1, y1, x2, y2)" for
    the located object. We convert these to rough circular/rectangular masks.
    """
    import re

    from PIL import Image

    def _fallback(image: Image.Image, prompt: str, label: str) -> Optional[np.ndarray]:
        try:
            result = vlm.locate([image], prompt)
            if not result or not isinstance(result, str):
                return None
            coords = re.findall(r"(\d+\.?\d*)", result)
            if len(coords) < 4:
                return None
            nums = [float(c) for c in coords[:4]]
            W, H = image.size
            x1, y1, x2, y2 = max(0, int(nums[0])), max(0, int(nums[1])), min(W, int(nums[2])), min(H, int(nums[3]))
            if x2 <= x1 or y2 <= y1:
                return None
            mask = np.zeros((H, W), dtype=bool)
            mask[y1:y2, x1:x2] = True
            return mask
        except Exception:
            return None

    return _fallback


def set_sam3_vlm(vlm) -> None:
    """Convenience: register a VLM instance as the SAM3 fallback."""
    register_sam3_fallback(make_vlm_sam3_fallback(vlm))


# ---------------------------------------------------------------------------
# Stub classes
# ---------------------------------------------------------------------------


class _StubTool:
    """Base stub: constructs fine, raises on any method call by default.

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


class _StubSAM3(_StubTool):
    """SAM3 stub with optional VLM-based CPU fallback for text-prompt segmentation.

    When a fallback is registered via register_sam3_fallback(), the key
    segmentation methods delegate to it instead of raising.
    """

    _tool_name = "SAM3"

    def segment_image_by_text(
        self,
        image,
        prompt: str,
        label: str = "",
    ) -> Any:
        """Segment image by text prompt — uses VLM fallback if registered."""
        lbl = label or prompt
        if _sam3_fallback:
            mask = _sam3_fallback(image, prompt, lbl)
            if mask is not None:
                from spatial_agent.kernel_types.per_frame_types import PerFrameMask
                return PerFrameMask(
                    masks=mask[np.newaxis, np.newaxis, ...],
                    labels=[lbl],
                    frame_height=image.height,
                    frame_width=image.width,
                )
        raise GpuBackendUnavailable(
            _MSG.format(tool=self._tool_name)
            + " No CPU fallback registered (register_sam3_fallback)."
        )

    def is_object_exist(self, image, object_name: str) -> dict:
        """Check if an object exists — uses VLM fallback if registered."""
        if _sam3_fallback:
            mask = _sam3_fallback(image, f"Find {object_name}", object_name)
            if mask is not None:
                area = int(mask.sum())
                return {
                    "exists": True,
                    "count": 1,
                    "area_pixels": area,
                    "summary": f"{object_name} found with {area} pixel area",
                }
            return {"exists": False, "count": 0, "area_pixels": 0, "summary": f"{object_name} not found"}
        raise GpuBackendUnavailable(_MSG.format(tool=self._tool_name))

    def segment_image_by_points(self, image, points, point_labels, label):
        raise GpuBackendUnavailable(_MSG.format(tool=self._tool_name))

    def segment_image_by_box(self, image, box, label):
        raise GpuBackendUnavailable(_MSG.format(tool=self._tool_name))

    def segment_video_by_text(self, prompts, **kwargs):
        raise GpuBackendUnavailable(_MSG.format(tool=self._tool_name))

    def segment_video_by_points(self, points_per_object, **kwargs):
        raise GpuBackendUnavailable(_MSG.format(tool=self._tool_name))

    def segment_video_by_box(self, boxes, **kwargs):
        raise GpuBackendUnavailable(_MSG.format(tool=self._tool_name))


class _StubReconstruct(_StubTool):
    _tool_name = "Reconstruct"


def install_gpu_stubs() -> None:
    """Patch ReconstructTool and SAM3Tool with stubs that defer the error.

    The stubs construct successfully (so ToolsModule.__init__ works) but
    raise GpuBackendUnavailable when any GPU-only tool method is called.

    SAM3 stub additionally supports a VLM-based CPU fallback — see
    register_sam3_fallback() and set_sam3_vlm().

    No-op when is_gpu_enabled() is True.
    """
    if is_gpu_enabled():
        return

    import spatial_agent.tools.reconstruct_tool as rt
    import spatial_agent.tools.sam3_tool as st

    rt.ReconstructTool = _StubReconstruct  # type: ignore[misc]
    st.SAM3Tool = _StubSAM3  # type: ignore[misc]
