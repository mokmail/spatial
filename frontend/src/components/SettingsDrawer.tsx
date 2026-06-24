import { useEffect, useState } from "react";
import type { DatasetInfo, ModelInfo, RunConfig } from "../types";
import { getDatasets, getModels } from "../api";
import { X, FlaskConical, Code2, Hash, LayoutList, GanttChartSquare, ToggleLeft } from "lucide-react";

interface Props {
  config: RunConfig;
  setConfig: (c: RunConfig) => void;
  onClose: () => void;
}

export function SettingsDrawer({ config, setConfig, onClose }: Props) {
  const [datasets, setDatasets] = useState<DatasetInfo[]>([]);
  const [models, setModels] = useState<ModelInfo[]>([]);

  useEffect(() => {
    getDatasets().then(setDatasets).catch(() => {});
  }, []);

  return (
    <>
      <div className="fixed inset-0 bg-black/50 z-30 animate-fade-in" onClick={onClose} />
      <div className="fixed top-0 right-0 w-[300px] h-full bg-zinc-900 border-l border-zinc-800 z-40 p-5 overflow-y-auto animate-slide-in flex flex-col gap-4">
        <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
          <span className="text-sm font-semibold text-zinc-100">Settings</span>
          <button
            onClick={onClose}
            className="flex items-center justify-center w-7 h-7 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors"
          >
            <X size={14} />
          </button>
        </div>

        <SettingSelect
          icon={<FlaskConical size={14} />}
          label="Mode"
          value={config.mode}
          onChange={(v) => setConfig({ ...config, mode: v as RunConfig["mode"] })}
          options={[
            { value: "interactive", label: "Interactive / custom" },
            { value: "benchmark", label: "Benchmark" },
          ]}
        />

        {config.mode === "benchmark" && (
          <SettingSelect
            icon={<LayoutList size={14} />}
            label="Benchmark dataset"
            value={config.dataset_config || ""}
            onChange={(v) => setConfig({ ...config, dataset_config: v })}
            options={datasets.map((d) => ({
              value: d.name,
              label: `${d.name} (${d.benchmark})`,
            }))}
          />
        )}

        <SettingSelect
          icon={<Code2 size={14} />}
          label="Executor type"
          value={config.executor_type}
          onChange={(v) => setConfig({ ...config, executor_type: v as RunConfig["executor_type"] })}
          options={[
            { value: "code", label: "code (SpatialClaw)" },
            { value: "react", label: "react (structured)" },
            { value: "single_pass", label: "single_pass" },
          ]}
        />

        <SettingSlider
          icon={<Hash size={14} />}
          label="Max steps"
          value={config.max_steps}
          min={1}
          max={60}
          onChange={(v) => setConfig({ ...config, max_steps: v })}
        />

        <SettingSlider
          icon={<GanttChartSquare size={14} />}
          label="Concurrency"
          value={config.concurrency}
          min={1}
          max={16}
          onChange={(v) => setConfig({ ...config, concurrency: v })}
        />

        <SettingSelect
          icon={<LayoutList size={14} />}
          label="Reconstruct backend"
          value={config.reconstruct_backend}
          onChange={(v) => setConfig({ ...config, reconstruct_backend: v as RunConfig["reconstruct_backend"] })}
          options={[
            { value: "da3", label: "da3 (Depth-Anything-3)" },
            { value: "pi3", label: "pi3" },
            { value: "mapanything", label: "mapanything" },
          ]}
        />

        <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer py-1">
          <ToggleLeft size={18} className="text-blue-400" />
          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={config.enable_reflection}
              onChange={(e) => setConfig({ ...config, enable_reflection: e.target.checked })}
              className="rounded border-zinc-700 bg-zinc-800 text-blue-500 focus:ring-blue-500 focus:ring-offset-0"
            />
            Enable reflection
          </div>
        </label>
      </div>
    </>
  );
}

function SettingSelect({
  icon,
  label,
  value,
  onChange,
  options,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="flex items-center gap-1.5 text-[11px] text-zinc-500 font-medium">
        {icon}
        {label}
      </label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="bg-zinc-950 text-zinc-300 border border-zinc-800 rounded-md px-2.5 py-1.5 text-xs cursor-pointer focus:outline-none focus:border-blue-500"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function SettingSlider({
  icon,
  label,
  value,
  min,
  max,
  onChange,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="flex items-center gap-1.5 text-[11px] text-zinc-500 font-medium">
        {icon}
        {label}
        <span className="ml-auto text-blue-400 font-semibold text-[11px]">{value}</span>
      </label>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(parseInt(e.target.value))}
      />
    </div>
  );
}
