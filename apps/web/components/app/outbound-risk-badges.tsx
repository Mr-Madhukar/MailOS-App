"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Check, Loader2, ShieldAlert, ShieldCheck, Sparkles } from "lucide-react";
import { toast } from "sonner";
import {
  analyzeOutboundRiskDeterministic,
  type GuardWarning,
  type OutboundRiskResult,
} from "@repo/services/ai/pre-send-guard-core";
import { trpc } from "~/trpc/client";

type OutboundRiskBadgesProps = Readonly<{
  to?: string;
  subject?: string;
  body: string;
  attachmentCount?: number;
  allowAiCheck?: boolean;
  onApplyRewrite?: (rewrite: string) => void;
}>;

/**
 * Shared Pre-Send Risk & Tone Guardrail component reused in Compose and Queue cards.
 * Deterministic checks run instantly in-browser with zero duplicated rules; optional
 * "Tone check" invokes the fast AI tier via `trpc.ai.checkOutboundRisk`.
 */
export function OutboundRiskBadges({
  to,
  subject,
  body,
  attachmentCount = 0,
  allowAiCheck = false,
  onApplyRewrite,
}: OutboundRiskBadgesProps) {
  const [aiResult, setAiResult] = useState<OutboundRiskResult | null>(null);
  const [checkedBody, setCheckedBody] = useState<string>("");

  const localResult = useMemo(
    () => analyzeOutboundRiskDeterministic({ to, subject, body, attachmentCount }),
    [to, subject, body, attachmentCount],
  );

  const checkRisk = trpc.ai.checkOutboundRisk.useMutation({
    onSuccess: (res) => {
      setAiResult(res);
      setCheckedBody(body);
      if (res.warnings.length === 0) {
        toast.success("Looks good — no tone or risk warnings.");
      }
    },
    onError: (e) => toast.error(e.message),
  });

  const activeResult = aiResult && checkedBody === body ? aiResult : localResult;
  const warnings: GuardWarning[] = activeResult.warnings;
  const canRunAi = allowAiCheck && body.trim().length >= 12;

  if (warnings.length === 0 && !canRunAi) {
    return null;
  }

  return (
    <div className="mailos-risk-wrap">
      {warnings.length > 0 ? (
        <ul className="mailos-risk-list" aria-label="Pre-send warnings">
          {warnings.map((w) => (
            <li
              key={`${w.code}-${w.title}`}
              className="mailos-risk-pill"
              data-severity={w.severity}
              title={w.detail}
            >
              {w.severity === "high" ? (
                <ShieldAlert size={11} aria-hidden="true" />
              ) : (
                <AlertTriangle size={11} aria-hidden="true" />
              )}
              <span>{w.title}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {activeResult.aiChecked && warnings.length === 0 ? (
        <span className="mailos-risk-pill" data-severity="ok">
          <ShieldCheck size={11} aria-hidden="true" />
          <span>Tone clear</span>
        </span>
      ) : null}

      {canRunAi ? (
        <button
          type="button"
          className="mailos-btn-ghost mailos-risk-btn"
          disabled={checkRisk.isPending}
          onClick={() =>
            checkRisk.mutate({
              to: to?.trim() || undefined,
              subject: subject?.trim() || undefined,
              body,
              attachmentCount,
              useAi: true,
            })
          }
        >
          {checkRisk.isPending ? (
            <Loader2 size={11} className="mailos-spin" aria-hidden="true" />
          ) : (
            <Sparkles size={11} aria-hidden="true" />
          )}
          {checkRisk.isPending ? "Checking…" : "Tone check"}
        </button>
      ) : null}

      {activeResult.suggestedRewrite && onApplyRewrite ? (
        <div className="mailos-risk-rewrite">
          <p className="mailos-risk-rewrite-text">{activeResult.suggestedRewrite}</p>
          <button
            type="button"
            className="mailos-btn-ghost mailos-risk-btn"
            onClick={() => {
              onApplyRewrite(activeResult.suggestedRewrite!);
              setAiResult(null);
            }}
          >
            <Check size={11} aria-hidden="true" />
            Apply rewrite
          </button>
        </div>
      ) : null}
    </div>
  );
}
