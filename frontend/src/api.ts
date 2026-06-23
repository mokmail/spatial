import type { DatasetInfo, EngineEvent, HealthStatus, RunConfig } from "./types";

const API = "/api";

export async function getHealth(): Promise<HealthStatus> {
  const r = await fetch(`${API}/health`);
  return r.json();
}

export async function getDatasets(): Promise<DatasetInfo[]> {
  const r = await fetch(`${API}/datasets`);
  return r.json();
}

export async function getModels(): Promise<HealthStatus["models"]> {
  const r = await fetch(`${API}/models`);
  return r.json();
}

export async function uploadFile(file: File): Promise<{ path: string; filename: string }> {
  const fd = new FormData();
  fd.append("file", file);
  const r = await fetch(`${API}/upload`, { method: "POST", body: fd });
  return r.json();
}

export async function submitRun(cfg: RunConfig): Promise<{ run_id: string; ws_url: string }> {
  const r = await fetch(`${API}/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cfg),
  });
  return r.json();
}

export function openEventSocket(
  wsUrl: string,
  onEvent: (e: EngineEvent) => void,
  onClose?: () => void,
  onError?: (e: Event) => void,
): WebSocket {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  const url = `${proto}//${location.host}${wsUrl}`;
  const ws = new WebSocket(url);
  ws.onopen = () => {
    console.log("[SpatialClaw] WebSocket connected:", url);
  };
  ws.onmessage = (ev) => {
    try {
      const data = JSON.parse(ev.data);
      console.log("[SpatialClaw] WS event:", data.event_type);
      onEvent(data);
    } catch (err) {
      console.error("[SpatialClaw] WS parse/handle error:", err, "raw:", ev.data);
    }
  };
  ws.onerror = (ev) => {
    console.error("[SpatialClaw] WebSocket error:", url);
    if (onError) onError(ev);
  };
  ws.onclose = (ev) => {
    console.log("[SpatialClaw] WebSocket closed:", ev.code, ev.reason);
    if (onClose) onClose();
  };
  return ws;
}