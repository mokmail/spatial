import { useEffect, useState } from "react";
import { getHealth } from "../api";
import type { HealthStatus } from "../types";

export function HealthBar() {
  const [status, setStatus] = useState<HealthStatus | null>(null);

  useEffect(() => {
    const tick = () => getHealth().then(setStatus).catch(() => setStatus(null));
    tick();
    const id = setInterval(tick, 5000);
    return () => clearInterval(id);
  }, []);

  const ollamaClass = status?.ollama_reachable ? "ok" : "err";
  const gpuClass = status?.gpu_enabled ? "ok" : "warn";

  return (
    <div className="healthbar">
      <span>
        <span className={`dot ${ollamaClass}`} /> Ollama {status?.ollama_reachable ? "online" : "offline"}
      </span>
      <span>
        <span className={`dot ${gpuClass}`} /> GPU {status?.gpu_enabled ? "enabled" : "CPU mode"}
      </span>
      <span>Active runs: {status?.active_runs ?? 0}</span>
      <span style={{ marginLeft: "auto", color: "#8b949e" }}>SpatialClaw Web GUI</span>
    </div>
  );
}