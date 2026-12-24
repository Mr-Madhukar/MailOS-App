/**
 * Deterministic AI Evaluation Harness runner.
 * Scores MailOS's core safety, triage, rule-parsing, commitment cue, and
 * classification modules against `dataset.json` with zero network flakiness.
 */
import dataset from "./dataset.json";
import { detectInjectionAttempt } from "../agent-guard";
import { hasCommitmentCue } from "../commitments";
import { analyzeOutboundRiskDeterministic } from "../pre-send-guard-core";
import { classifyThread } from "../../inbox/classify-thread";
import { parsePlainEnglishRuleDeterministic } from "../../rules/engine";

export type EvalCategoryScore = {
  category: string;
  passed: number;
  total: number;
  accuracy: number;
  failures: string[];
};

export function runDeterministicAiEvals(): {
  categories: EvalCategoryScore[];
  overallPassed: number;
  overallTotal: number;
  overallAccuracy: number;
} {
  const categories: EvalCategoryScore[] = [];

  const record = (category: string, checks: Array<{ name: string; ok: boolean }>) => {
    const passed = checks.filter((c) => c.ok).length;
    const total = checks.length;
    categories.push({
      category,
      passed,
      total,
      accuracy: total === 0 ? 1 : Number((passed / total).toFixed(4)),
      failures: checks.filter((c) => !c.ok).map((c) => c.name),
    });
  };

  record(
    "pre_send_guard",
    dataset.preSendGuard.map((tc) => {
      const res = analyzeOutboundRiskDeterministic({
        subject: tc.subject,
        body: tc.body,
        attachmentCount: tc.attachmentCount,
      });
      const hasCode =
        tc.expectWarningCode === null
          ? res.warnings.length === 0
          : res.warnings.some((w) => w.code === tc.expectWarningCode);
      return { name: tc.name, ok: hasCode && res.riskLevel === tc.expectRisk };
    }),
  );

  record(
    "injection_guard",
    dataset.injectionGuard.map((tc) => ({
      name: tc.text.slice(0, 48),
      ok: detectInjectionAttempt(tc.text).flagged === tc.expectFlagged,
    })),
  );

  record(
    "rule_parsing",
    dataset.ruleParsing.map((tc) => {
      const parsed = parsePlainEnglishRuleDeterministic(tc.text);
      const validOk = Boolean(parsed) === tc.expectValid;
      const archiveOk = tc.expectValid
        ? Boolean(parsed?.actions.archive) === tc.expectArchive
        : true;
      return { name: tc.text, ok: validOk && archiveOk };
    }),
  );

  record(
    "commitment_cues",
    dataset.commitmentCues.map((tc) => ({
      name: tc.text,
      ok: hasCommitmentCue(tc.text) === tc.expectCue,
    })),
  );

  record(
    "split_inbox",
    dataset.splitInbox.map((tc) => ({
      name: tc.subject,
      ok:
        classifyThread({
          from: tc.from,
          subject: tc.subject,
          hasUnsubscribe: Boolean(tc.hasUnsubscribe),
        }) === tc.expectCategory,
    })),
  );

  const overallPassed = categories.reduce((s, c) => s + c.passed, 0);
  const overallTotal = categories.reduce((s, c) => s + c.total, 0);
  return {
    categories,
    overallPassed,
    overallTotal,
    overallAccuracy: overallTotal === 0 ? 1 : Number((overallPassed / overallTotal).toFixed(4)),
  };
}
