import { useState } from "react";
import type { EngineEvent } from "../types";

interface Props {
  finalAnswer: string | null;
  terminationReason: string | null;
  rawEvents: EngineEvent[];
  logs: string;
}

export function ResultsPanel({ finalAnswer, terminationReason, rawEvents, logs }: Props) {
  const [tab, setTab] = useState<"answer" | "raw" | "logs">("answer");

  return (
    <div className="rightbar">
      <div className="tabs">
        <div className={`tab${tab === "answer" ? " active" : ""}`} onClick={() => setTab("answer")}>Answer</div>
        <div className={`tab${tab === "raw" ? " active" : ""}`} onClick={() => setTab("raw")}>Raw events</div>
        <div className={`tab${tab === "logs" ? " active" : ""}`} onClick={() => setTab("logs")}>Logs</div>
      </div>

      {tab === "answer" && (
        <div>
          {finalAnswer ? (
            <>
              <div className="label">Final answer</div>
              <div style={{ padding: "0.5rem 0" }}>{finalAnswer}</div>
              {terminationReason && <div className="label">Termination: {terminationReason}</div>}
            </>
          ) : (
            <div className="label">No answer yet.</div>
          )}
        </div>
      )}

      {tab === "raw" && (
        <pre className="code" style={{ maxHeight: "60vh", overflowY: "auto" }}>
          {rawEvents.map((e) => JSON.stringify(e, null, 2)).join("\n---\n")}
        </pre>
      )}

      {tab === "logs" && (
        <pre className="code" style={{ maxHeight: "60vh", overflowY: "auto" }}>{logs}</pre>
      )}
    </div>
  );
}