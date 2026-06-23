import type { EngineEvent, StepCard } from "../types";
import { StepCard as StepCardComp } from "./StepCard";

interface Props {
  steps: StepCard[];
  rawEvents: EngineEvent[];
}

export function LiveRunViewer({ steps, rawEvents }: Props) {
  if (!steps.length && !rawEvents.length) {
    return <div className="viewer"><div className="label">No run yet. Start a run to see the agent loop live.</div></div>;
  }
  return (
    <div className="viewer">
      <div className="timeline">
        {steps.map((s) => (
          <StepCardComp key={s.id} step={s} />
        ))}
      </div>
    </div>
  );
}