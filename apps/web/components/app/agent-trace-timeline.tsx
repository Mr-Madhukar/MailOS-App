"use client";

import { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronUp, GitBranch, RotateCcw, SkipForward } from "lucide-react";

export type UiAgentTraceStep = {
  node: string;
  label: string;
  status: "ok" | "retry" | "skipped";
  ms: number;
};

type AgentTraceTimelineProps = Readonly<{
  steps: UiAgentTraceStep[];
}>;

function StepIcon({ status }: Readonly<{ status: UiAgentTraceStep["status"] }>) {
  if (status === "retry") return <RotateCcw size={11} aria-hidden="true" />;
  if (status === "skipped") return <SkipForward size={11} aria-hidden="true" />;
  return <CheckCircle2 size={11} aria-hidden="true" />;
}

/** Compact collapsible LangGraph execution trace rendered in /agent. */
export function AgentTraceTimeline({ steps }: AgentTraceTimelineProps) {
  const [expanded, setExpanded] = useState(false);
  if (steps.length === 0) return null;

  const totalMs = steps.reduce((sum, s) => sum + s.ms, 0);

  return (
    <div className="mailos-trace-wrap">
      <button
        type="button"
        className="mailos-bundle-chip"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
      >
        <GitBranch size={11} aria-hidden="true" />
        <span>
          LangGraph trace · {steps.length} step{steps.length === 1 ? "" : "s"} ({totalMs}ms)
        </span>
        {expanded ? <ChevronUp size={11} aria-hidden="true" /> : <ChevronDown size={11} aria-hidden="true" />}
      </button>

      {expanded ? (
        <ol className="mailos-trace-list" aria-label="LangGraph execution steps">
          {steps.map((step, idx) => (
            <li
              key={`${step.node}-${idx}`}
              className="mailos-rule-pill"
              data-kind={step.status === "ok" ? "action" : "condition"}
              style={{ gap: 5 }}
            >
              <StepIcon status={step.status} />
              <span>{step.label}</span>
              <span style={{ opacity: 0.7 }}>{step.ms}ms</span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
