import type { StepCard as StepCardData } from "../types";
import { CodeBlock } from "./CodeBlock";
import { ImageViewer } from "./ImageViewer";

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

interface Props { step: StepCardData; }
export function StepCard({ step }: Props) {
  const label = STAGE_LABELS[step.event_type] || step.event_type;
  return (
    <div className="step-card">
      <h4>Step {step.step_index + 1}: {label}</h4>
      {step.plan && <div className="label">Plan</div>}
      {step.plan && <div>{step.plan}</div>}
      {step.purpose && <div className="label">Purpose</div>}
      {step.purpose && <div>{step.purpose}</div>}
      {step.reasoning && <div className="label">Reasoning</div>}
      {step.reasoning && <div>{step.reasoning}</div>}
      {step.next_goal && <div className="label">Next goal</div>}
      {step.next_goal && <div>{step.next_goal}</div>}
      {step.code && <CodeBlock code={step.code} />}
      {step.stdout && <div className="label">stdout</div>}
      {step.stdout && <pre className="code">{step.stdout}</pre>}
      {step.stderr && <div className="label">stderr</div>}
      {step.stderr && <pre className="code">{step.stderr}</pre>}
      {step.error && (
        <>
          <span className="chip gpu-warn">error</span>
          <pre className="code" style={{ color: "var(--red)" }}>{step.error}</pre>
        </>
      )}
      {step.new_variables && Object.keys(step.new_variables).length > 0 && (
        <>
          <div className="label">New variables</div>
          <pre className="code">{JSON.stringify(step.new_variables, null, 2)}</pre>
        </>
      )}
      {step.show_images && step.show_images.length > 0 && <ImageViewer images={step.show_images} />}
    </div>
  );
}