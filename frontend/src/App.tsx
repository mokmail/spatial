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
      setFinalAnswer(((d.final_answer as Record<string, string> | null)?.text) ?? null);
      setTerminationReason((d.termination_reason as string) ?? null);
      setRunning(false);
    }
    if (e.event_type === "run_error") {
      setRunning(false);
      setTerminationReason("error");
    }
    if (e.event_type === "run_end") {
      setRunning(false);
      wsRef.current?.close();
    }

    const stepIdx = e.step_index ?? 0;
    setSteps((prev) => {
      const id = `${e.event_type}-${stepIdx}-${prev.length}`;
      const card: StepCard = {
        id,
        event_type: e.event_type,
        step_index: stepIdx,
        code: e.data.code as string | undefined,
        stdout: e.data.stdout as string | undefined,
        stderr: e.data.stderr as string | undefined,
        error: e.data.error as string | undefined,
        plan: e.data.plan as string | undefined,
        purpose: e.data.purpose as string | undefined,
        reasoning: e.data.reasoning as string | undefined,
        next_goal: e.data.next_goal as string | undefined,
        new_variables: e.data.new_variables as Record<string, string> | undefined,
        show_images: e.data.show_images as { label: string; b64: string }[] | undefined,
        timestamp: e.data.timestamp as string | undefined,
      };
      return [...prev, card];
    });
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
      wsRef.current = openEventSocket(ws_url, handleEvent);
    } catch (err) {
      setRunning(false);
      setTerminationReason(`submit failed: ${err}`);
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