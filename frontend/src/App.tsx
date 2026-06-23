import { useCallback, useRef, useState } from "react";
import { HealthBar } from "./components/HealthBar";
import { RunPanel } from "./components/RunPanel";
import { InputArea } from "./components/InputArea";
import { LiveRunViewer } from "./components/LiveRunViewer";
import { ResultsPanel } from "./components/ResultsPanel";
import { openEventSocket, submitRun } from "./api";
import type { EngineEvent, RunConfig, StepCard } from "./types";

const DEFAULT_CONFIG: RunConfig = {
  mode: "interactive",
  question: "",
  image_paths: [],
  num_frames: 8,
  model_tag: "gemma4:31b-cloud",
  executor_type: "code",
  concurrency: 1,
  max_steps: 30,
  reconstruct_backend: "da3",
  enable_reflection: false,
};

// Map engine event data fields to StepCard fields.
// The engine sends: plan_text, raw_response, code, stdout, stderr, error,
// feedback_text, new_variables, answer, etc.
function mapEventToCard(e: EngineEvent, prevLen: number): StepCard {
  const d = e.data as Record<string, any>;
  const stepIdx = e.step_index ?? d.step_index ?? d.step_count ?? 0;

  let code = d.code as string | undefined;
  let stdout = d.stdout as string | undefined;
  let stderr = d.stderr as string | undefined;
  let error = d.error as string | undefined;
  let plan = d.plan as string | undefined;
  let purpose = d.purpose as string | undefined;
  let reasoning = d.reasoning as string | undefined;
  let nextGoal = d.next_goal as string | undefined;
  let newVariables = d.new_variables as Record<string, string> | undefined;

  // plan event stores plan text in plan_text
  if (e.event_type === "plan") {
    plan = d.plan_text as string | undefined;
  }

  // llm_call stores everything in raw_response — parse out Purpose/Reasoning/Next Goal/Code
  if (e.event_type === "llm_call" && d.raw_response) {
    const raw = d.raw_response as string;
    purpose = extractSection(raw, "Purpose");
    reasoning = extractSection(raw, "Reasoning");
    nextGoal = extractSection(raw, "Next Goal");
    const codeMatch = raw.match(/```python\n([\s\S]*?)```/);
    if (codeMatch) code = codeMatch[1].trim();
  }

  // feedback event stores text in feedback_text
  if (e.event_type === "feedback") {
    stdout = d.feedback_text as string | undefined;
  }

  // execution event: new_variables may be a list of var names
  if (e.event_type === "execution" && Array.isArray(d.new_variables)) {
    const vars: Record<string, string> = {};
    for (const v of d.new_variables) {
      vars[v] = "set";
    }
    newVariables = vars;
  }

  return {
    id: `${e.event_type}-${stepIdx}-${prevLen}`,
    event_type: e.event_type,
    step_index: stepIdx,
    code,
    stdout,
    stderr,
    error,
    plan,
    purpose,
    reasoning,
    next_goal: nextGoal,
    new_variables: newVariables,
    show_images: d.show_images as { label: string; b64: string }[] | undefined,
    timestamp: d.timestamp as string | undefined,
  };
}

function extractSection(text: string, section: string): string | undefined {
  const pattern = "\\*\\*" + section + "\\*\\*:?\\s*(.+?)(?=\\*\\*\\w|```|$)";
  const re = new RegExp(pattern, "s");
  const m = text.match(re);
  return m ? m[1].trim() : undefined;
}

export function App() {
  const [config, setConfig] = useState<RunConfig>(DEFAULT_CONFIG);
  const [question, setQuestion] = useState("");
  const [uploadedPaths, setUploadedPaths] = useState<string[]>([]);
  const [numFrames, setNumFrames] = useState(8);
  const [isVideo, setIsVideo] = useState(false);
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState<StepCard[]>([]);
  const [rawEvents, setRawEvents] = useState<EngineEvent[]>([]);
  const [finalAnswer, setFinalAnswer] = useState<string | null>(null);
  const [terminationReason, setTerminationReason] = useState<string | null>(null);
  const [logs, setLogs] = useState("");
  const wsRef = useRef<WebSocket | null>(null);

  const handleEvent = useCallback((e: EngineEvent) => {
    setRawEvents((prev) => [...prev, e]);
    setLogs((prev) => prev + JSON.stringify(e) + "\n");

    if (e.event_type === "run_completed") {
      const d = e.data as Record<string, unknown>;
      const fa = d.final_answer as Record<string, string> | null | undefined;
      setFinalAnswer(fa?.text ?? null);
      setTerminationReason((d.termination_reason as string) ?? null);
      setRunning(false);
    }
    if (e.event_type === "run_error") {
      const d = e.data as Record<string, unknown>;
      setRunning(false);
      setTerminationReason("error: " + (d.error ?? "unknown"));
    }
    if (e.event_type === "run_end") {
      setRunning(false);
      wsRef.current?.close();
    }

    setSteps((prev) => [...prev, mapEventToCard(e, prev.length)]);
  }, []);

  const onRun = async () => {
    setSteps([]);
    setRawEvents([]);
    setFinalAnswer(null);
    setTerminationReason(null);
    setLogs("");
    setRunning(true);

    const cfg: RunConfig = {
      ...config,
      question,
      image_paths: uploadedPaths,
      num_frames: numFrames,
    };
    try {
      const { ws_url } = await submitRun(cfg);
      wsRef.current = openEventSocket(
        ws_url,
        handleEvent,
        // onClose: if the WS closes without run_end, reset running
        () => setRunning(false),
        // onError
        () => {
          setRunning(false);
          setTerminationReason("WebSocket connection failed");
        },
      );
    } catch (err) {
      setRunning(false);
      setTerminationReason("submit failed: " + String(err));
    }
  };

  return (
    <div className="app">
      <HealthBar />
      <div className="main">
        <RunPanel config={config} setConfig={setConfig} onRun={onRun} running={running} />
        <div className="center">
          {config.mode === "interactive" && (
            <InputArea
              question={question}
              setQuestion={setQuestion}
              uploadedPaths={uploadedPaths}
              setUploadedPaths={setUploadedPaths}
              numFrames={numFrames}
              setNumFrames={setNumFrames}
              isVideo={isVideo}
              setIsVideo={setIsVideo}
            />
          )}
          <LiveRunViewer steps={steps} rawEvents={rawEvents} />
        </div>
        <ResultsPanel
          finalAnswer={finalAnswer}
          terminationReason={terminationReason}
          rawEvents={rawEvents}
          logs={logs}
        />
      </div>
    </div>
  );
}