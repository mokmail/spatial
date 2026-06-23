# SpatialClaw Web GUI — Design

**Date:** 2026-06-23
**Status:** Approved (user-signed-off)
**Source repo:** https://github.com/NVlabs/SpatialClaw

## Goal

A browser-based frontend that exposes every feature of the NVlabs/SpatialClaw
spatial-reasoning agent repo that can run on this host, orchestrated by
docker-compose, using the host's already-running Ollama as the VLM backbone.

## Host constraints (verified)

- **No NVIDIA GPU.** `nvidia-smi` is absent and Docker has no GPU runtime.
  SpatialClaw's GPU perception tools — SAM3 video segmentation and
  Depth-Anything-3 / Pi3 / MapAnything 3-D reconstruction — are GPU-only
  (H100-class). They **cannot execute on this host**.
- **Ollama** listens on `127.0.0.1:11434` (host loopback only). Of the 18
  installed models, **`gemma4:31b-cloud`** is the only one confirmed to accept
  images and correctly describe them (vision-language capable). It is the
  default VLM backbone. `ministral-3:14b-cloud` and `kimi-k2.5:cloud` also
  accept images; `minimax-m3:cloud` does **not** (text-only).
- Many host ports are occupied by ~30 running containers. Free ports selected:
  **8123** (frontend), **8124** (BFF), **8125** (engine, internal-only).

## Architecture

Three docker-compose services plus the host Ollama:

```
 Browser ──HTTP/WS──► frontend (Vite+React, :8123)
                          │ (served static, proxies API to BFF)
                          ▼
                      BFF (FastAPI, :8124)  ◄── browser WebSocket: /run/ws
                          │ internal HTTP/WS
                          ▼
                      engine (cloned SpatialClaw + ollama_shim, :8125 internal)
                          │ OpenAI-compatible /v1/chat/completions
                          ▼
                      host Ollama  http://host.docker.internal:11434/v1
                                   (gemma4:31b-cloud)
```

**Why three containers:** clean separation of the static SPA, the
browser-facing WebSocket orchestrator (BFF), and the heavy engine that runs
the cloned repo. The BFF is the only published API port; the engine is
internal-only. Only the BFF and engine need `host.docker.internal` to reach
Ollama.

### Engine container

- Built from a Dockerfile that `git clone --recursive NVlabs/SpatialClaw`,
  runs `bash spatial_agent/scripts/setup.sh --agent` (the agent env only —
  vLLM/CUDA envs are skipped because Ollama is the backbone), installs
  `tools/third_party/sam3` as editable (needed for the import surface, even
  though inference will be stubbed), and adds a single shim module
  `spatial_agent/ollama_shim.py`.
- **Shim responsibility:** the repo's LLM client already speaks the
  OpenAI-compatible protocol and accepts `llm_base_url` / `llm_model` /
  `llm_api_key` from its model JSON configs, and Ollama exposes an
  OpenAI-compatible `/v1/chat/completions` that accepts base64
  `image_url` data URLs (same format as OpenAI). The integration is therefore
  primarily a **config layer**, not a monkeypatch: a generated model JSON
  points at Ollama (`base_url=http://host.docker.internal:11434/v1`,
  `api_key=bearer`, `model=gemma4:31b-cloud`). The small `ollama_shim.py` module
  only handles (a) generating that model JSON at runtime from the GUI's model
  selector, (b) mapping the paper's `served_name` to the Ollama tag, and
  (c) falling back to a thin adapter **only if** a role's request shape
  diverges from what Ollama accepts. Everything else — the LangGraph workflow,
  AST safety check, persistent Jupyter kernel, planning/reflection loops,
  `ReturnAnswer`, `show()`, benchmark loaders, CoT baseline,
  `single_pass`/`react` executor variants — is reused **unmodified**.
- Build is heavy (~15–30 min) but one-time; layered caching keeps rebuilds
  fast.

### GPU tool handling

- SAM3 / Reconstruct wrappers stay in place in the repo.
- When `SPATIALCLAW_GPU_SERVER_URL` is unset, invoking one raises a
  structured `GpuBackendUnavailable` error inside the kernel. The agent's
  feedback node receives the error string and may choose a CPU fallback or
  report it. The UI shows a yellow "GPU tool unavailable" chip on that step
  and the run continues — the loop treats it like any other tool error.
- CPU-side tools (geometry, drawing, `vlm.locate/ask_with_thinking`, NumPy,
  SciPy, Matplotlib) run fully inside the engine container.
- Setting `SPATIALCLAW_GPU_SERVER_URL` later flips the tools live with no
  rebuild (env var only).

## Features / UI surfaces

The GUI exposes **every repo feature that can run without a GPU**:

### A. Run panel (left sidebar)

- **Model selector** — dropdown of Ollama models from `/api/tags`; default
  `gemma4:31b-cloud`; vision-capable models flagged with a "vision" badge.
  Per-role hyperparameters (`main`/`planning`/`vlm`/`vlm_grounding`/`general` —
  `max_tokens`, `temperature`, `enable_thinking`) editable in a collapsible
  accordion, mirroring the `roles` block of the paper's model JSON.
- **Dataset/benchmark selector** — dropdown of all 20 benchmark dataset
  configs (`spatial_agent/config/dataset/*.json`). Selecting one loads its
  metadata (question types, frame sampling, tool list). Also an
  **"Interactive / custom"** mode for ad-hoc questions with user-supplied
  images/video.
- **Executor type** — `code` (SpatialClaw, default) / `react` / `single_pass`
  — mirrors `--executor_type` (Table 2 of the paper).
- **Concurrency** — `--concurrency` slider (1–16).
- **Max steps** — `SPATIAL_AGENT_MAX_STEPS` override.
- **Reconstruct backend** — `pi3` / `da3` / `mapanything` dropdown (only
  honored when a GPU server URL is set; otherwise disabled with tooltip).

### B. Input area (center top)

- Drag-drop or click to upload **images** (PNG/JPG) or **video**
  (mp4/mov/avi). For video, a frame sampler (ffmpeg, reused from the repo's
  loaders) shows sampled frames and lets the user adjust `num_frames`.
- Question text box. Benchmark mode loads question + media from the dataset;
  interactive mode takes user-supplied inputs.

### C. Live run viewer (center, main attraction)

- The five-stage loop rendered as a vertical timeline:
  **Planning → Code Gen → Execute → Feedback → Answer**, each step a card.
- Each **Code Gen** card shows the agent's purpose/reasoning/next-goal
  markdown plus the generated Python cell (syntax-highlighted).
- Each **Execute** card shows stdout, tracebacks, a summary of new kernel
  variables, and any images the agent registered via `show()` (rendered
  inline as base64).
- Streaming: the BFF relays LangGraph events over WebSocket so cards appear
  live as the agent steps.
- A "kernel state" inspector shows current variables in the persistent
  Jupyter kernel after each step (collapsible).

### D. Results & logs (right sidebar / bottom tabs)

- **Answer** tab — the final `ReturnAnswer(...)` output rendered, plus
  correctness scoring when a benchmark provides ground truth.
- **Per-sample outputs** — the repo's HTML report writer output is viewable
  inline (the repo already produces per-session HTML reports under
  `spatial_agent/visualization_server/`).
- **Raw events** — the full LangGraph event stream JSON for debugging.
- **Logs** — tailed `spatial_agent/logs/` output.

### E. System / health bar (top)

- Ollama connectivity dot (ping `/api/tags`).
- GPU server status (shows "Not configured (CPU mode)" when no
  `SPATIALCLAW_GPU_SERVER_URL`).
- Active runs counter.

## Data flow per run

1. Browser opens a WebSocket to `ws://localhost:8124/run/ws`.
2. BFF calls engine's internal HTTP `POST /run` with the resolved config
   (model tag, dataset or interactive payload, executor type, concurrency,
   max steps, uploaded media saved to a shared volume).
3. Engine spawns a LangGraph run. For interactive mode it builds a one-sample
   in-memory dataset; for benchmark mode it loads the selected
   `dataset/*.json` loader.
4. The LLM client in the engine is routed at Ollama:
   `base_url=http://host.docker.internal:11434/v1`,
   `model=gemma4:31b-cloud`, `api_key=bearer`. The shim maps the paper's
   `served_name` → the Ollama tag.
5. As LangGraph emits node events (plan, code, execute, feedback, answer),
   the engine streams them over an internal WebSocket to the BFF, which fans
   them out to the browser. `show()` images are base64-embedded in the event
   payload.
6. On `ReturnAnswer(...)` the engine finalizes; for benchmark runs it scores
   against ground truth and writes the standard per-sample HTML report to
   the shared volume, viewable in the Results tab.

## Error handling

- **GPU tool invoked without backend** → `GpuBackendUnavailable` raised
  inside the kernel; the agent's feedback node receives the error string and
  may choose a CPU fallback or report it. UI shows a yellow "GPU tool
  unavailable" chip on that step; the run continues.
- **Ollama unreachable** → top-bar dot turns red; the BFF returns HTTP 503
  with a clear message; active runs are marked failed.
- **Ollama model not vision-capable** → BFF warns at submit time
  (`gemma4:31b-cloud` default is marked safe).
- **Kernel traceback / AST safety rejection** → surfaced verbatim in the
  Execute card (the repo's normal behavior); the loop continues.
- **Run exceeds max steps** → loop terminates with a "did not commit answer"
  status, shown in the Answer tab.

## Ports

- Frontend: **8123** (host).
- BFF: **8124** (host) — only API port exposed to the browser.
- Engine: **8125** (internal, not published).
- No conflict with the host's ~30 running containers (verified against
  `ss -tln` and `docker ps`).

## Docker compose

- `extra_hosts: ["host.docker.internal:host-gateway"]` on engine + BFF so
  they reach Ollama on `127.0.0.1:11434` of the host.
- One named volume for uploads + per-sample HTML reports, shared between BFF
  and engine.
- Engine Dockerfile: clone `--recursive`, `setup.sh --agent`, editable SAM3
  install, add `ollama_shim.py`. Heavy one-time build.
- `.env` at compose root holds `OLLAMA_BASE_URL`, `OLLAMA_VISION_MODEL`,
  optional `SPATIALCLAW_GPU_SERVER_URL`.

## Testing

- **Unit (engine shim):** pytest checks the shim maps a model config →
  Ollama request correctly, and that a mocked Ollama response round-trips
  through the LangGraph `main` role. Uses `respx` to mock Ollama.
- **Unit (BFF):** FastAPI TestClient tests for the WebSocket run endpoint
  with a stubbed engine, verifying event relay and the 503 path when Ollama
  is down.
- **Integration smoke:** a `compose.test.yml` brings up BFF + a
  mocked-Ollama container; asserts the frontend loads, a run completes, and
  an answer card renders. Uses a tiny stub model returning a canned plan +
  `ReturnAnswer("yes")`.
- **Manual:** a `make smoke` target runs a real one-question interactive run
  against the host Ollama with a sample image.

## Out of scope

- The GPU perception tools (SAM3, Depth-Anything-3, Pi3, MapAnything) cannot
  run on this host. They are stubbed, not reimplemented. Wiring a real GPU
  server is a later config-only step (`SPATIALCLAW_GPU_SERVER_URL`).
- The vLLM server and SLURM chain-job managers from the repo are not used
  (Ollama replaces vLLM; there is no SLURM cluster).
- FP8 / DeepGEMM build steps are skipped (no GPU, no vLLM).