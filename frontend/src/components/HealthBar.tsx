import { useEffect, useState } from "react";
import { getHealth } from "../api";
import type { HealthStatus, ModelInfo } from "../types";
import { Activity, Cpu, Globe, Settings } from "lucide-react";

interface Props {
  configModel: string;
  models: ModelInfo[];
  onModelChange: (tag: string) => void;
  onSettingsClick: () => void;
}

export function HealthBar({ configModel, models, onModelChange, onSettingsClick }: Props) {
  const [status, setStatus] = useState<HealthStatus | null>(null);

  useEffect(() => {
    const tick = () => getHealth().then(setStatus).catch(() => setStatus(null));
    tick();
    const id = setInterval(tick, 5000);
    return () => clearInterval(id);
  }, []);

  return (
    <header className="flex-shrink-0 flex items-center gap-3 px-4 py-2.5 bg-zinc-900 border-b border-zinc-800 z-20">
      <div className="flex items-center gap-2.5">
        <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white text-xs font-bold">
          SC
        </div>
        <div>
          <h1 className="text-sm font-semibold text-zinc-100 tracking-tight">SpatialClaw</h1>
          <p className="text-[11px] text-zinc-500 leading-none">Spatial Reasoning AI</p>
        </div>
      </div>

      <div className="ml-auto flex items-center gap-3">
        <span className="flex items-center gap-1.5 text-[11px] text-zinc-400">
          <span className={`w-1.5 h-1.5 rounded-full ${status?.ollama_reachable ? "bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.5)]" : "bg-red-500"}`} />
          {status?.ollama_reachable ? (
            <><Globe size={10} className="text-emerald-400" /> Online</>
          ) : "Offline"}
        </span>

        <span className="flex items-center gap-1.5 text-[11px] text-zinc-400">
          <span className={`w-1.5 h-1.5 rounded-full ${status?.gpu_enabled ? "bg-emerald-500" : "bg-amber-500"}`} />
          <Cpu size={10} className={status?.gpu_enabled ? "text-emerald-400" : "text-amber-400"} />
          {status?.gpu_enabled ? "GPU" : "CPU"}
        </span>

        <span className="flex items-center gap-1.5 text-[11px] text-zinc-400">
          <Activity size={10} className="text-zinc-500" />
          {status?.active_runs ?? 0}
        </span>

        <select
          className="bg-zinc-950 text-zinc-300 border border-zinc-800 rounded-md px-2 py-1 text-[11px] cursor-pointer focus:outline-none focus:border-blue-500 max-w-[160px] truncate"
          value={configModel}
          onChange={(e) => onModelChange(e.target.value)}
        >
          {models.map((m) => (
            <option key={m.tag} value={m.tag}>
              {m.tag}{m.is_vision ? " (vision)" : ""}
            </option>
          ))}
        </select>

        <button
          onClick={onSettingsClick}
          className="flex items-center justify-center w-7 h-7 rounded-md border border-zinc-800 text-zinc-400 hover:text-zinc-100 hover:border-zinc-700 hover:bg-zinc-800 transition-colors"
          title="Settings"
        >
          <Settings size={14} />
        </button>
      </div>
    </header>
  );
}
