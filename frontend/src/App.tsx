import { useCallback, useEffect, useRef, useState } from "react";
import { HealthBar } from "./components/HealthBar";
import { ChatMessage } from "./components/ChatMessage";
import { InputArea } from "./components/InputArea";
import { PredefinedPrompts } from "./components/PredefinedPrompts";
import { SettingsDrawer } from "./components/SettingsDrawer";
import { openEventSocket, submitRun, getModels } from "./api";
import type { EngineEvent, ModelInfo, RunConfig, ChatMessage as ChatMessageData } from "./types";
import { Bot } from "lucide-react";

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

function mapEventToCard(e: EngineEvent, idSuffix: number) {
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

  if (e.event_type === "plan") {
    plan = d.plan_text as string | undefined;
  }

  if (e.event_type === "llm_call" && d.raw_response) {
    const raw = d.raw_response as string;
    purpose = extractSection(raw, "Purpose");
    reasoning = extractSection(raw, "Reasoning");
    nextGoal = extractSection(raw, "Next Goal");
    const codeMatch = raw.match(/```python\n([\s\S]*?)```/);
    if (codeMatch) code = codeMatch[1].trim();
  }

  if (e.event_type === "feedback") {
    stdout = d.feedback_text as string | undefined;
  }

  if (e.event_type === "execution" && Array.isArray(d.new_variables)) {
    const vars: Record<string, string> = {};
    for (const v of d.new_variables) {
      vars[v] = "set";
    }
    newVariables = vars;
  }

  return {
    id: `${e.event_type}-${stepIdx}-${idSuffix}`,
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
  } as any;
}

function extractSection(text: string, section: string): string | undefined {
  const pattern = "\\*\\*" + section + "\\*\\*:?\\s*(.+?)(?=\\*\\*\\w|```|$)";
  const re = new RegExp(pattern, "s");
  const m = text.match(re);
  return m ? m[1].trim() : undefined;
}

export function App() {
  const [messages, setMessages] = useState<ChatMessageData[]>([]);
  const [config, setConfig] = useState<RunConfig>(DEFAULT_CONFIG);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [running, setRunning] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const streamingMsgId = useRef<string | null>(null);
  const stepCounter = useRef(0);
  const chatRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getModels().then(setModels).catch(() => {});
  }, []);

  const scrollToBottom = () => {
    if (chatRef.current) {
      requestAnimationFrame(() => {
        chatRef.current!.scrollTop = chatRef.current!.scrollHeight;
      });
    }
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleEvent = useCallback((e: EngineEvent) => {
    if (e.event_type === "run_completed") {
      const d = e.data as Record<string, unknown>;
      const fa = d.final_answer as Record<string, string> | null | undefined;
      const msgId = streamingMsgId.current;
      if (msgId) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? { ...m, finalAnswer: fa?.text ?? null, terminationReason: (d.termination_reason as string) ?? null, isStreaming: false, text: fa?.text ?? "" }
              : m,
          ),
        );
      }
      streamingMsgId.current = null;
      setRunning(false);
      return;
    }

    if (e.event_type === "run_error") {
      const d = e.data as Record<string, unknown>;
      const msgId = streamingMsgId.current;
      if (msgId) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? { ...m, text: "Error: " + (d.error ?? "unknown"), isStreaming: false }
              : m,
          ),
        );
      }
      streamingMsgId.current = null;
      setRunning(false);
      return;
    }

    if (e.event_type === "run_end") {
      setRunning(false);
      wsRef.current?.close();
      return;
    }

    stepCounter.current += 1;
    const step = mapEventToCard(e, stepCounter.current);
    const msgId = streamingMsgId.current;
    if (msgId && step) {
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== msgId) return m;
          const stepImages = step.show_images?.length ? step.show_images : undefined;
          const newOutputImages = stepImages
            ? [...(m.outputImages || []), ...stepImages]
            : m.outputImages;
          return { ...m, steps: [...(m.steps || []), step], outputImages: newOutputImages };
        }),
      );
    }
  }, []);

  const handleSubmit = async (data: { text: string; imagePaths: string[]; isVideo: boolean; numFrames: number }) => {
    if ((!data.text && data.imagePaths.length === 0) || running) return;

    const userMsg: ChatMessageData = {
      id: `user-${Date.now()}`,
      role: "user",
      text: data.text,
      imagePreviews: undefined,
      uploadedPaths: data.imagePaths,
      timestamp: Date.now(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setRunning(true);

    const cfg: RunConfig = {
      ...config,
      question: data.text,
      image_paths: data.imagePaths,
      num_frames: data.numFrames,
    };

    try {
      const { ws_url } = await submitRun(cfg);

      const assistantId = `assistant-${Date.now()}`;
      streamingMsgId.current = assistantId;

      setMessages((prev) => [
        ...prev,
        {
          id: assistantId,
          role: "assistant",
          text: "",
          isStreaming: true,
          timestamp: Date.now(),
        },
      ]);

      wsRef.current = openEventSocket(
        ws_url,
        handleEvent,
        () => {
          if (streamingMsgId.current) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === streamingMsgId.current
                  ? { ...m, isStreaming: false }
                  : m,
              ),
            );
            streamingMsgId.current = null;
          }
          setRunning(false);
        },
        () => {
          streamingMsgId.current = null;
          setRunning(false);
        },
      );
    } catch (err) {
      setRunning(false);
      setMessages((prev) => [
        ...prev,
        {
          id: `error-${Date.now()}`,
          role: "assistant",
          text: "Error: " + String(err),
          timestamp: Date.now(),
        },
      ]);
    }
  };

  const handlePromptSelect = (text: string) => {
    const inputEvent = new CustomEvent("set-chat-input", { detail: text });
    window.dispatchEvent(inputEvent);
  };

  const handleModelChange = (tag: string) => {
    setConfig((prev) => ({ ...prev, model_tag: tag }));
  };

  return (
    <div className="flex flex-col h-screen max-h-screen">
      <HealthBar
        configModel={config.model_tag}
        models={models}
        onModelChange={handleModelChange}
        onSettingsClick={() => setSettingsOpen((v) => !v)}
      />

      <div className="flex-1 overflow-y-auto min-h-0 px-4 pt-4 pb-2 scrollbar-thin" ref={chatRef}>
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center gap-3 text-center px-4">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-blue-500/20">
              <Bot size={28} className="text-white" />
            </div>
            <h2 className="text-lg font-semibold text-zinc-300">SpatialClaw</h2>
            <p className="text-xs text-zinc-500 max-w-sm leading-relaxed">
              Upload an image or video and ask a spatial reasoning question.
              The agent will analyze the scene and provide a detailed answer.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {messages.map((msg) => (
              <ChatMessage key={msg.id} message={msg} />
            ))}
          </div>
        )}
      </div>

      <PredefinedPrompts onSelect={handlePromptSelect} />
      <InputArea onSubmit={handleSubmit} running={running} />

      {settingsOpen && (
        <SettingsDrawer config={config} setConfig={setConfig} onClose={() => setSettingsOpen(false)} />
      )}
    </div>
  );
}
