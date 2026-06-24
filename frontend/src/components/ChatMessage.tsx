import { useEffect, useState } from "react";
import type { ChatMessage as ChatMessageData } from "../types";
import { ImageViewer } from "./ImageViewer";
import {
  Bot,
  User,
  ChevronRight,
  Lightbulb,
  Brain,
  Terminal,
  MessageSquare,
  CheckCircle2,
  AlertCircle,
  Crosshair,
} from "lucide-react";

function stepDotClass(eventType: string): string {
  if (["plan", "init"].includes(eventType)) return "bg-blue-500";
  if (eventType === "llm_call") return "bg-orange-500";
  if (["execution", "answer_submitted"].includes(eventType)) return "bg-emerald-500";
  if (eventType === "feedback") return "bg-amber-500";
  return "bg-zinc-500";
}

function stepIcon(eventType: string): React.ReactNode {
  const map: Record<string, React.ReactNode> = {
    plan: <Lightbulb size={12} />,
    llm_call: <Brain size={12} />,
    execution: <Terminal size={12} />,
    feedback: <MessageSquare size={12} />,
    answer_submitted: <CheckCircle2 size={12} />,
    condense: <Crosshair size={12} />,
  };
  return map[eventType] || <ChevronRight size={12} />;
}

function stepLabel(eventType: string): string {
  const labels: Record<string, string> = {
    run_started: "Started",
    init: "Init",
    plan: "Plan",
    llm_call: "Code Gen",
    execution: "Execute",
    feedback: "Feedback",
    answer_submitted: "Answer",
    condense: "Condense",
    evaluation: "Evaluation",
    session_usage: "Usage",
    run_completed: "Completed",
    run_error: "Error",
    run_end: "Done",
  };
  return labels[eventType] || eventType;
}

interface Props {
  message: ChatMessageData;
}

export function ChatMessage({ message }: Props) {
  const [openSteps, setOpenSteps] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!message.steps?.length) return;
    const newOpen = new Set(openSteps);
    let changed = false;
    for (const step of message.steps) {
      if (step.show_images?.length && !newOpen.has(step.id)) {
        newOpen.add(step.id);
        changed = true;
      }
    }
    if (changed) setOpenSteps(newOpen);
  }, [message.steps]);

  const toggleStep = (stepId: string) => {
    setOpenSteps((prev) => {
      const next = new Set(prev);
      if (next.has(stepId)) next.delete(stepId);
      else next.add(stepId);
      return next;
    });
  };

  const hasContent = (step: any) => {
    return !!(
      step.plan || step.purpose || step.reasoning || step.next_goal ||
      step.code || step.stdout || step.stderr || step.error ||
      (step.new_variables && Object.keys(step.new_variables).length > 0) ||
      (step.show_images && step.show_images.length > 0)
    );
  };

  if (message.role === "user") {
    return (
      <div className="flex gap-3 animate-fade-in flex-row-reverse">
        <div className="w-8 h-8 rounded-full bg-blue-600 flex items-center justify-center text-white text-[11px] font-semibold flex-shrink-0 mt-1">
          <User size={14} />
        </div>
        <div className="max-w-[75%] min-w-[60px] bg-blue-600 text-white rounded-2xl rounded-br-md px-3.5 py-2.5 text-sm leading-relaxed">
          {message.text && <div className="whitespace-pre-wrap break-words">{message.text}</div>}
          {message.imagePreviews?.length ? (
            <div className="flex flex-wrap gap-1.5 mt-2">
              {message.imagePreviews.map((img, i) => (
                <img key={i} src={img.blobUrl} alt={img.name} title={img.name} className="w-16 h-16 object-cover rounded-lg border border-white/15" />
              ))}
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="flex gap-3 animate-fade-in">
      <div className="w-8 h-8 rounded-full bg-gradient-to-br from-emerald-500 to-blue-600 flex items-center justify-center text-white text-[11px] font-semibold flex-shrink-0 mt-1">
        <Bot size={14} />
      </div>

      <div className={`max-w-[75%] min-w-[60px] bg-zinc-900 border border-zinc-800 rounded-2xl rounded-bl-md px-3.5 py-2.5 text-sm leading-relaxed ${message.isStreaming ? "border-blue-500/50 shadow-[0_0_12px_rgba(59,130,246,0.1)]" : ""}`}>
        {message.isStreaming && !message.steps?.length && !message.finalAnswer && (
          <div className="flex gap-1 py-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-zinc-500 animate-pulse-dot" />
            <span className="w-1.5 h-1.5 rounded-full bg-zinc-500 animate-pulse-dot" style={{ animationDelay: "0.2s" }} />
            <span className="w-1.5 h-1.5 rounded-full bg-zinc-500 animate-pulse-dot" style={{ animationDelay: "0.4s" }} />
          </div>
        )}

        {message.steps?.length ? (
          <div className="flex flex-col gap-1.5 mt-1">
            {message.steps.map((step) => {
              const isOpen = openSteps.has(step.id);
              const contentful = hasContent(step);
              return (
                <div key={step.id} className="bg-zinc-950 border border-zinc-800 rounded-lg overflow-hidden">
                  <div
                    className={`flex items-center justify-between px-2.5 py-1.5 text-[11px] text-zinc-400 select-none ${contentful ? "cursor-pointer hover:bg-zinc-900" : ""} transition-colors`}
                    onClick={() => contentful && toggleStep(step.id)}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className={`w-1.5 h-1.5 rounded-full ${stepDotClass(step.event_type)}`} />
                      <span className="text-zinc-400">{stepIcon(step.event_type)}</span>
                      <span>
                        Step {step.step_index + 1}: <span className="text-zinc-300">{stepLabel(step.event_type)}</span>
                      </span>
                    </div>
                    {contentful && (
                      <ChevronRight size={12} className={`transition-transform ${isOpen ? "rotate-90" : ""} text-zinc-500`} />
                    )}
                  </div>
                  {isOpen && contentful && (
                    <div className="px-2.5 pb-2.5 pt-1 border-t border-zinc-800 text-[11px] leading-relaxed space-y-1">
                      {step.plan && <Section label="Plan" text={step.plan} />}
                      {step.purpose && <Section label="Purpose" text={step.purpose} />}
                      {step.reasoning && <Section label="Reasoning" text={step.reasoning} />}
                      {step.next_goal && <Section label="Next Goal" text={step.next_goal} />}
                      {step.code && (
                        <>
                          <div className="text-[10px] text-zinc-500 pt-1 font-medium">Code</div>
                          <pre className="bg-zinc-950 border border-zinc-800 rounded-md p-2 mt-0.5 font-mono text-[10px] leading-relaxed text-zinc-300 overflow-x-auto whitespace-pre-wrap break-words">{step.code}</pre>
                        </>
                      )}
                      {step.stdout && <Section label="Output" text={step.stdout} mono />}
                      {step.stderr && <Section label="Stderr" text={step.stderr} mono className="text-orange-400" />}
                      {step.error && <Section label="Error" text={step.error} mono className="text-red-400" />}
                      {step.new_variables && Object.keys(step.new_variables).length > 0 && (
                        <Section label="Variables" text={JSON.stringify(step.new_variables, null, 2)} mono />
                      )}
                      {step.show_images?.length ? <ImageViewer images={step.show_images} /> : null}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : null}

        {message.outputImages?.length ? (
          <ImageViewer images={message.outputImages} />
        ) : null}

        {message.isStreaming && (message.steps?.length ?? 0) > 0 && !message.finalAnswer && (
          <div className="flex gap-1 mt-2">
            <span className="w-1.5 h-1.5 rounded-full bg-zinc-500 animate-pulse-dot" />
            <span className="w-1.5 h-1.5 rounded-full bg-zinc-500 animate-pulse-dot" style={{ animationDelay: "0.2s" }} />
            <span className="w-1.5 h-1.5 rounded-full bg-zinc-500 animate-pulse-dot" style={{ animationDelay: "0.4s" }} />
          </div>
        )}

        {message.finalAnswer && (
          <div className="mt-2 p-2.5 bg-gradient-to-br from-emerald-500/5 to-blue-500/5 border border-emerald-500/20 rounded-lg">
            <div className="text-[10px] font-semibold text-emerald-400 uppercase tracking-wider mb-1">Answer</div>
            <div className="text-sm leading-relaxed text-zinc-200">{message.finalAnswer}</div>
            {message.terminationReason && (
              <div className="mt-1 text-[10px] text-zinc-500">— {message.terminationReason}</div>
            )}
          </div>
        )}

        {message.text && !message.finalAnswer && message.text.startsWith("Error:") && (
          <div className="flex items-center gap-1.5 text-red-400 text-xs mt-1">
            <AlertCircle size={12} />
            {message.text}
          </div>
        )}
      </div>
    </div>
  );
}

function Section({ label, text, mono, className }: { label: string; text: string; mono?: boolean; className?: string }) {
  return (
    <>
      <div className="text-[10px] text-zinc-500 pt-1 font-medium">{label}</div>
      {mono ? (
        <pre className={`bg-zinc-950 border border-zinc-800 rounded-md p-2 mt-0.5 font-mono text-[10px] leading-relaxed text-zinc-300 overflow-x-auto whitespace-pre-wrap break-words ${className || ""}`}>{text}</pre>
      ) : (
        <div className={`text-[11px] text-zinc-300 leading-relaxed ${className || ""}`}>{text}</div>
      )}
    </>
  );
}
