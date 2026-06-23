# engine/Dockerfile
FROM python:3.11-slim AS base

# System deps: ffmpeg for video frame sampling, git for cloning, build tools for sam3
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg git build-essential pkg-config \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /SpatialClaw

# Clone the repo (shallow + submodules)
RUN git clone --depth 1 --recursive https://github.com/NVlabs/SpatialClaw.git /SpatialClaw

# Install agent dependencies
RUN pip install --no-cache-dir -r /SpatialClaw/spatial_agent/requirements/requirements-agent.txt

# Install sam3 as editable (needed for import surface even when stubbed)
RUN pip install --no-cache-dir -e "/SpatialClaw/tools/third_party/sam3[dev]" || \
    echo "WARN: sam3 editable install failed; stubs will handle absence"

# Install engine-specific deps
COPY requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt

# Copy the GUI integration layer into the repo's package tree
COPY spatialclaw_gui /SpatialClaw/spatialclaw_gui
COPY tests /app/tests

ENV SPATIALCLAW_REPO_DIR=/SpatialClaw
ENV PYTHONPATH=/SpatialClaw:${PYTHONPATH}

EXPOSE 8125
CMD ["uvicorn", "spatialclaw_gui.server:app", "--host", "0.0.0.0", "--port", "8125"]