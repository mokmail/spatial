# SpatialClaw Web GUI

A browser frontend for [NVlabs/SpatialClaw](https://github.com/NVlabs/SpatialClaw), running the spatial-reasoning agent with your host's Ollama as the VLM backbone.

## Quickstart

```bash
cp .env.example .env
make build    # ~15-30 min (clones SpatialClaw, installs agent env)
make up
```

Open http://localhost:8123.

## How it works

- **frontend** (port 8123): React SPA with a live five-stage agent loop viewer.
- **bff** (port 8124): FastAPI WebSocket orchestrator.
- **engine** (internal): clones SpatialClaw, runs the LangGraph workflow + Jupyter kernel, streams events via a `SessionLogger` hook, and calls host Ollama (`gemma4:31b-cloud`) through its OpenAI-compatible `/v1` endpoint.
- **Ollama** (host, port 11434): provides the VLM backbone. No GPU needed for the LLM.

## GPU perception tools

SAM3 and Depth-Anything-3 require an H100-class GPU. Without one they return a `GpuBackendUnavailable` error the agent surfaces cleanly; CPU-side tools (geometry, drawing, VLM queries) work fully. To enable, set `SPATIALCLAW_GPU_SERVER_URL` in `.env` to a running GPU tool server.

## Modes

- **Interactive**: upload images/video, ask a question, watch the agent loop live.
- **Benchmark**: select one of 20 dataset configs and run the first sample.

## Development

```bash
make test      # unit tests in engine + bff containers
make smoke     # integration test with mock Ollama
make logs      # tail container logs
make down      # stop
```