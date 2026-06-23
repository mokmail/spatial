import { useEffect, useState } from "react";
import { getDatasets, getModels } from "../api";
import type { DatasetInfo, ModelInfo, RunConfig } from "../types";

interface Props {
  config: RunConfig;
  setConfig: (c: RunConfig) => void;
  onRun: () => void;
  running: boolean;
}

export function RunPanel({ config, setConfig, onRun, running }: Props) {
  const [datasets, setDatasets] = useState<DatasetInfo[]>([]);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [showRoles, setShowRoles] = useState(false);

  useEffect(() => {
    getDatasets().then(setDatasets).catch(() => {});
    getModels().then(setModels).catch(() => {});
  }, []);

  return (
    <div className="sidebar">
      <h3>Run</h3>

      <label className="label">Mode</label>
      <select value={config.mode} onChange={(e) => setConfig({ ...config, mode: e.target.value as RunConfig["mode"] })}>
        <option value="interactive">Interactive / custom</option>
        <option value="benchmark">Benchmark</option>
      </select>

      <label className="label">Model (VLM)</label>
      <select value={config.model_tag} onChange={(e) => setConfig({ ...config, model_tag: e.target.value })}>
        {models.map((m) => (
          <option key={m.tag} value={m.tag}>
            {m.tag} {m.is_vision ? "✓vision" : ""}
          </option>
        ))}
      </select>

      {config.mode === "benchmark" && (
        <>
          <label className="label">Benchmark dataset</label>
          <select
            value={config.dataset_config || ""}
            onChange={(e) => setConfig({ ...config, dataset_config: e.target.value })}
          >
            {datasets.map((d) => (
              <option key={d.name} value={d.name}>{d.name} ({d.benchmark})</option>
            ))}
          </select>
        </>
      )}

      <label className="label">Executor type</label>
      <select
        value={config.executor_type}
        onChange={(e) => setConfig({ ...config, executor_type: e.target.value as RunConfig["executor_type"] })}
      >
        <option value="code">code (SpatialClaw)</option>
        <option value="react">react (structured tool calls)</option>
        <option value="single_pass">single_pass</option>
      </select>

      <label className="label">Max steps: {config.max_steps}</label>
      <input
        type="range" min="1" max="60" value={config.max_steps}
        onChange={(e) => setConfig({ ...config, max_steps: parseInt(e.target.value) })}
      />

      <label className="label">Concurrency: {config.concurrency}</label>
      <input
        type="range" min="1" max="16" value={config.concurrency}
        onChange={(e) => setConfig({ ...config, concurrency: parseInt(e.target.value) })}
      />

      <label className="label">Reconstruct backend</label>
      <select
        value={config.reconstruct_backend}
        onChange={(e) => setConfig({ ...config, reconstruct_backend: e.target.value as RunConfig["reconstruct_backend"] })}
      >
        <option value="da3">da3 (Depth-Anything-3)</option>
        <option value="pi3">pi3</option>
        <option value="mapanything">mapanything</option>
      </select>

      <label className="label">
        <input
          type="checkbox"
          checked={config.enable_reflection}
          onChange={(e) => setConfig({ ...config, enable_reflection: e.target.checked })}
        /> Enable reflection
      </label>

      <button onClick={onRun} disabled={running} style={{ width: "100%", marginTop: "1rem" }}>
        {running ? "Running…" : "Start run"}
      </button>
    </div>
  );
}