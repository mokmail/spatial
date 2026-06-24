"""CPU-based class-consistent image colorization overlay tool.

Provides ClassColorizer: colorize image regions by semantic class with a
consistent color palette, alpha blending, and legend generation.

Designed to be imported and used by the SpatialClaw agent in its Python
code execution environment (Jupyter kernel). Works entirely CPU-side with
PIL and numpy — no GPU required.

Usage (inside the agent's code):
    from spatialclaw_gui.colorize import ClassColorizer

    # Generate a colored overlay from segmentation masks
    # masks: dict of {class_name: numpy boolean mask array (H, W)}
    overlay = ClassColorizer.colorize(
        image=original_pil_image,
        masks={"car": car_mask, "person": person_mask},
    )
    feedback.show(overlay, label="Class-colored segmentation")

    # Or with a custom color map:
    overlay = ClassColorizer.colorize(
        image=image,
        masks=masks,
        class_colors={"car": (255, 0, 0), "person": (0, 255, 0)},
    )

    # Get a legend separately:
    legend = ClassColorizer.create_legend(
        class_names={"car": "red", "person": "green"}
    )
"""

from typing import Dict, List, Optional, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFont


class ClassColorizer:
    """Colorize image regions by semantic class with a consistent palette.

    Provides:
      - Fixed semantic color palette (class name → RGB)
      - Alpha-blended overlay compositing
      - Legend generation
      - Support for boolean masks and bounding boxes
    """

    # Fixed semantic palette: 20 distinct colors mapped by class name hash
    SEMANTIC_PALETTE: Dict[str, Tuple[int, int, int]] = {
        "person": (220, 20, 60),
        "rider": (255, 0, 100),
        "car": (0, 0, 142),
        "truck": (0, 0, 70),
        "bus": (0, 60, 100),
        "train": (0, 80, 100),
        "motorcycle": (0, 0, 230),
        "bicycle": (119, 11, 32),
        "road": (128, 64, 128),
        "sidewalk": (244, 35, 232),
        "building": (70, 70, 70),
        "wall": (102, 102, 156),
        "fence": (190, 153, 153),
        "vegetation": (107, 142, 35),
        "tree": (152, 251, 152),
        "sky": (70, 130, 180),
        "water": (0, 80, 160),
        "terrain": (139, 90, 43),
        "ground": (160, 160, 160),
        "object": (255, 255, 0),
    }

    _FALLBACK_COLORS = [
        (255, 99, 71),
        (50, 205, 50),
        (65, 105, 225),
        (255, 165, 0),
        (147, 112, 219),
        (255, 20, 147),
        (0, 206, 209),
        (210, 105, 30),
        (60, 179, 113),
        (255, 69, 0),
        (30, 144, 255),
        (218, 112, 214),
        (46, 139, 87),
        (250, 128, 114),
        (72, 209, 204),
    ]

    @classmethod
    def get_color(cls, class_name: str) -> Tuple[int, int, int]:
        """Look up or generate a color for a class name."""
        name = class_name.strip().lower()
        if name in cls.SEMANTIC_PALETTE:
            return cls.SEMANTIC_PALETTE[name]
        idx = hash(name) % len(cls._FALLBACK_COLORS)
        return cls._FALLBACK_COLORS[idx]

    @classmethod
    def colorize(
        cls,
        image: Image.Image,
        masks: Dict[str, np.ndarray],
        class_colors: Optional[Dict[str, Tuple[int, int, int]]] = None,
        alpha: float = 0.5,
        outline: bool = True,
    ) -> Image.Image:
        """Produce a semi-transparent class-colored overlay over the image.

        Args:
            image: Input RGB PIL image.
            masks: Dict of {class_name: boolean mask array (H, W)}.
                   Masks should be numpy bool arrays matching the image size.
            class_colors: Optional dict of {class_name: (R, G, B)}.
                          Falls back to SEMANTIC_PALETTE for missing names.
            alpha: Overlay opacity (0 = transparent, 1 = solid).
            outline: Draw white contours around each mask region.

        Returns:
            RGBA PIL Image composited over the original.
        """
        img_arr = np.array(image.convert("RGBA"), dtype=np.uint8)
        H, W = img_arr.shape[:2]

        overlay = np.zeros((H, W, 3), dtype=np.uint8)
        occupied = np.zeros((H, W), dtype=bool)

        for class_name, mask in masks.items():
            if mask.ndim != 2 or mask.shape != (H, W):
                continue
            color = class_colors.get(class_name, cls.get_color(class_name)) if class_colors else cls.get_color(class_name)
            overlap = mask & ~occupied
            if not overlap.any():
                continue
            overlay[overlap] = color
            occupied |= overlap

            if outline:
                from scipy.ndimage import binary_dilation
                struct = np.ones((3, 3), dtype=bool)
                dilated = binary_dilation(overlap, struct)
                contour = dilated & ~overlap
                overlay[contour] = (255, 255, 255)

        # Alpha composite
        alpha_mask = occupied.astype(np.float32) * alpha
        for c in range(3):
            img_arr[:, :, c] = (
                img_arr[:, :, c] * (1.0 - alpha_mask) + overlay[:, :, c] * alpha_mask
            ).astype(np.uint8)

        return Image.fromarray(img_arr, "RGBA")

    @classmethod
    def colorize_from_bboxes(
        cls,
        image: Image.Image,
        bboxes: Dict[str, List[Tuple[int, int, int, int]]],
        class_colors: Optional[Dict[str, Tuple[int, int, int]]] = None,
        alpha: float = 0.3,
    ) -> Image.Image:
        """Colorize from bounding boxes instead of masks.

        Args:
            image: Input RGB PIL image.
            bboxes: Dict of {class_name: list of (x1, y1, x2, y2)}.
                    Coordinates are in pixel space.
            class_colors: Optional custom color map.
            alpha: Overlay opacity.

        Returns:
            RGBA PIL Image with bbox overlays.
        """
        img_arr = np.array(image.convert("RGBA"), dtype=np.uint8)
        H, W = img_arr.shape[:2]

        overlay = np.zeros((H, W, 3), dtype=np.uint8)
        occupied = np.zeros((H, W), dtype=bool)

        from PIL import ImageDraw

        draw_overlay = ImageDraw.Draw(Image.fromarray(overlay))

        for class_name, boxes in bboxes.items():
            color = class_colors.get(class_name, cls.get_color(class_name)) if class_colors else cls.get_color(class_name)
            for (x1, y1, x2, y2) in boxes:
                x1, x2 = max(0, min(W, int(x1))), max(0, min(W, int(x2)))
                y1, y2 = max(0, min(H, int(y1))), max(0, min(H, int(y2)))
                if x2 <= x1 or y2 <= y1:
                    continue
                fill = (*color, int(255 * alpha))
                draw_overlay.rectangle([x1, y1, x2, y2], fill=fill, outline=(255, 255, 255), width=2)

        img_arr = np.array(image.convert("RGBA"), dtype=np.uint8)
        return Image.fromarray(img_arr, "RGBA")

    @classmethod
    def create_legend(
        cls,
        class_names: Dict[str, str],
        class_colors: Optional[Dict[str, Tuple[int, int, int]]] = None,
        font_size: int = 14,
    ) -> Image.Image:
        """Create a legend image showing class names with their colors.

        Args:
            class_names: Dict of {class_name: display_label}.
            class_colors: Optional dict of custom colors.
            font_size: Font size for labels.

        Returns:
            RGB PIL Image with legend entries.
        """
        names = list(class_names.keys())
        if not names:
            return Image.new("RGB", (1, 1), (0, 0, 0))

        try:
            font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", font_size)
        except (IOError, OSError):
            font = ImageFont.load_default()

        swatch_size = 16
        padding = 6
        line_height = font_size + 8

        max_label = max(len(class_names[n]) for n in names)
        approx_char_width = font_size * 0.6
        text_width = int(max_label * approx_char_width)
        legend_w = swatch_size + padding + text_width + padding * 2
        legend_h = len(names) * line_height + padding * 2

        legend = Image.new("RGBA", (legend_w, legend_h), (0, 0, 0, 0))
        draw = ImageDraw.Draw(legend)

        for i, name in enumerate(names):
            color = class_colors.get(name, cls.get_color(name)) if class_colors else cls.get_color(name)
            y = padding + i * line_height
            draw.rectangle(
                [padding, y, padding + swatch_size, y + swatch_size],
                fill=color + (255,),
                outline=(255, 255, 255, 128),
            )
            draw.text(
                (padding + swatch_size + padding // 2, y - 2),
                class_names[name],
                fill=(255, 255, 255, 230),
                font=font,
            )

        return legend
