import type { StepCard as StepCardData } from "../types";
import { CodeBlock } from "./CodeBlock";
import { ImageViewer } from "./ImageViewer";

interface Props { step: StepCardData; }
export function StepCard({ step }: Props) {
  const label = STAGE_LABELS[step.event_type] || step.event_type;
  return (
    <div className="bg-zinc-950 border border-zinc-800 rounded-lg p-3 text-[12px]">
      <h4 className="text-[11px] font-semibold text-zinc-400 mb-2 uppercase tracking-wider">
        Step {step.step_index + 1}: {label}
      </h4>
      {step.plan && <Section label="Plan" text={step.plan} />}
      {step.purpose && <Section label="Purpose" text={step.purpose} />}
      {step.reasoning && <Section label="Reasoning" text={step.reasoning} />}
      {step.next_goal && <Section label="Next Goal" text={step.next_goal} />}
      {step.code && (
        <>
          <div className="text-[10px] text-zinc-500 mt-2 mb-0.5 font-medium">Code</div>
          <CodeBlock code={step.code} />
        </>
      )}
      {step.stdout && <Section label="Output" text={step.stdout} mono />}
      {step.stderr && <Section label="Stderr" text={step.stderr} mono />}
      {step.error && (
        <>
          <div className="inline-block text-[10px] px-1.5 py-0.5 rounded-full bg-red-500/10 text-red-400 mt-2">
            error
          </div>
          <pre className="bg-zinc-950 border border-zinc-800 rounded-md p-2 mt-1 font-mono text-[11px] leading-relaxed text-red-400 overflow-x-auto whitespace-pre-wrap break-words">
            {step.error}
          </pre>
        </>
      )}
      {step.new_variables && Object.keys(step.new_variables).length > 0 && (
        <Section label="Variables" text={JSON.stringify(step.new_variables, null, 2)} mono />
      )}
      {step.show_images?.length ? <ImageViewer images={step.show_images} /> : null}
    </div>
  );
}

function Section({ label, text, mono }: { label: string; text: string; mono?: boolean }) {
  return (
    <>
      <div className="text-[10px] text-zinc-500 mt-2 mb-0.5 font-medium">{label}</div>
      {mono ? (
        <pre className="bg-zinc-950 border border-zinc-800 rounded-md p-2 font-mono text-[11px] leading-relaxed text-zinc-300 overflow-x-auto whitespace-pre-wrap break-words">
          {text}
        </pre>
      ) : (
        <div className="text-[12px] text-zinc-300 leading-relaxed">{text}</div>
      )}
    </>
  );
}

const STAGE_LABELS: Record<string, string> = {
  run_started: "Run Started",
  init: "Initialize",
  plan: "Planning",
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
