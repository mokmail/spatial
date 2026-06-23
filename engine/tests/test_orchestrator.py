# engine/tests/test_orchestrator.py
import asyncio
import pytest

from spatialclaw_gui.orchestrator import EventCollector, InteractiveSample


def test_event_collector_captures_events():
    collector = EventCollector()
    collector.log_step("sess1", {"event_type": "plan", "plan": "do X"})
    collector.log_step("sess1", {"event_type": "llm_call"})
    events = collector.drain()
    assert len(events) == 2
    assert events[0]["event_type"] == "plan"
    assert events[1]["event_type"] == "llm_call"
    assert all("timestamp" in e for e in events)


def test_event_collector_drain_clears():
    collector = EventCollector()
    collector.log_step("s", {"event_type": "plan"})
    collector.drain()
    assert collector.drain() == []


def test_interactive_sample_from_images(tmp_path):
    img_path = tmp_path / "a.png"
    # minimal 1x1 PNG
    import struct, zlib
    def chunk(t, d):
        c = t + d
        return struct.pack('>I', len(d)) + c + struct.pack('>I', zlib.crc32(c) & 0xffffffff)
    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 1, 1, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(b'\x00\xff\x00\x00')) + chunk(b'IEND', b'')
    img_path.write_bytes(png)
    sample = InteractiveSample.from_paths(
        question="What is in this image?",
        image_paths=[str(img_path)],
    )
    assert sample.question == "What is in this image?"
    assert len(sample.images) == 1
    assert sample.answer is None
    assert sample.video_source is None