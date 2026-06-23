# bff/bff/ollama_proxy.py
"""Probe the host Ollama and classify which models are vision-capable."""
import os
from typing import List, Tuple

import httpx

# Tags confirmed (via image probe) to accept image_url data URIs.
# Updated empirically; extend as more models are verified.
_KNOWN_VISION_TAGS = frozenset({
    "gemma4:31b-cloud",
    "ministral-3:14b-cloud",
    "kimi-k2.5:cloud",
})


def is_vision_model(tag: str) -> bool:
    """Heuristic: known vision tags + family hints in the tag name."""
    if tag in _KNOWN_VISION_TAGS:
        return True
    t = tag.lower()
    return any(k in t for k in ("vl", "vision", "llava", "multimodal", "gemma4"))


async def probe_ollama(base_url: str) -> Tuple[bool, List[dict]]:
    """Ping Ollama /api/tags. Returns (reachable, models_list).

    Each model dict: {tag, family, size_bytes, is_vision}.
    """
    try:
        async with httpx.AsyncClient(timeout=5) as c:
            r = await c.get(f"{base_url}/api/tags")
            if r.status_code != 200:
                return False, []
            data = r.json()
    except Exception:
        return False, []
    models = []
    for m in data.get("models", []):
        tag = m.get("name", "")
        fams = (m.get("details", {}) or {}).get("families") or []
        models.append({
            "tag": tag,
            "family": fams[0] if fams else None,
            "size_bytes": m.get("size"),
            "is_vision": is_vision_model(tag),
        })
    return True, models