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

export function openEventSocket(wsUrl: string, onEvent: (e: EngineEvent) => void): WebSocket {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  const url = `${proto}//${location.host}${wsUrl}`;
  const ws = new WebSocket(url);
  ws.onmessage = (ev) => {
    try {
      onEvent(JSON.parse(ev.data));
    } catch { /* ignore parse errors */ }
  };
  return ws;
}