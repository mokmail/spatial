export interface HealthStatus {
  ollama_reachable: boolean;
  ollama_base_url: string;
  gpu_enabled: boolean;
  active_runs: number;
  models: ModelInfo[];
}

export interface ModelInfo {
  tag: string;
  family: string | null;
  size_bytes: number | null;
  is_vision: boolean | null;
}

export interface DatasetInfo {
  name: string;
  benchmark: string;
  tools_to_use: string[];
  question_types: string[] | null;
}

export interface RunConfig {
  mode: "interactive" | "benchmark";
  question?: string;
  image_paths?: string[];
  video_path?: string;
  num_frames: number;
  dataset_config?: string;
  limit?: number;
  sample_ids?: string[];
  model_tag: string;
  role_overrides?: Record<string, Record<string, unknown>>;
  executor_type: "code" | "react" | "single_pass";
  concurrency: number;
  max_steps: number;
  reconstruct_backend: "pi3" | "da3" | "mapanything";
  enable_reflection: boolean;
}

export interface EngineEvent {
  run_id: string;
  event_type:
    | "run_started" | "plan" | "llm_call" | "execution" | "feedback"
    | "answer_submitted" | "condense" | "evaluation" | "session_usage"
    | "run_completed" | "run_error" | "run_end";
  session_id?: string;
  step_index?: number;
  data: Record<string, unknown>;
}

export interface StepCard {
  id: string;
  event_type: string;
  step_index: number;
  code?: string;
  stdout?: string;
  stderr?: string;
  error?: string;
  plan?: string;
  purpose?: string;
  reasoning?: string;
  next_goal?: string;
  new_variables?: Record<string, string>;
  show_images?: { label: string; b64: string }[];
  timestamp?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  imagePreviews?: { blobUrl: string; name: string }[];
  uploadedPaths?: string[];
  steps?: StepCard[];
  finalAnswer?: string | null;
  terminationReason?: string | null;
  isStreaming?: boolean;
  outputImages?: { label: string; b64: string }[];
  timestamp: number;
}

export interface PredefinedPrompt {
  icon: string;
  label: string;
  text: string;
}

export interface OverlayImage {
  label: string;
  b64: string;
  isLegend?: boolean;
  classNames?: string[];
  classColors?: Record<string, [number, number, number]>;
}