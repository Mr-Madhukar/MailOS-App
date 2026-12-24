/**
 * Browser-safe, zero-dependency Pre-Send Outbound Risk Guardrail.
 * Shared verbatim by Compose (instant client checks), Queue cards, and
 * server-side `pre-send-guard.ts` so rules are never duplicated.
 */

export type GuardRiskLevel = "low" | "medium" | "high";

export type GuardWarningCode =
  | "missing_attachment"
  | "secret_leak"
  | "empty_subject"
  | "harsh_tone"
  | "excessive_caps"
  | "unclear_ask";

export type GuardWarning = {
  code: GuardWarningCode;
  severity: GuardRiskLevel;
  title: string;
  detail: string;
};

export type OutboundRiskInput = {
  to?: string;
  subject?: string;
  body: string;
  attachmentCount?: number;
};

export type OutboundRiskResult = {
  score: number;
  riskLevel: GuardRiskLevel;
  warnings: GuardWarning[];
  suggestedRewrite?: string;
  aiChecked: boolean;
};

const ATTACHMENT_MENTION_PATTERNS: readonly RegExp[] = [
  /\bi(?:'ve| have)?\s+attached\b/i,
  /\bplease\s+find\s+attached\b/i,
  /\bsee\s+(?:the\s+)?attached\b/i,
  /\battached\s+(?:is|are|file|pdf|doc|invoice|deck|resume)\b/i,
  /\benclosed\s+(?:is|are|file)\b/i,
];

const SECRET_PATTERNS: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: "OpenAI/API key", re: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
  { label: "GitHub token", re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { label: "Google API key", re: /\bAIza[0-9A-Za-z_-]{25,}\b/ },
  { label: "AWS access key", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { label: "Slack token", re: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/ },
  { label: "Private key block", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { label: "Bearer token", re: /\bBearer\s+[a-z0-9._-]{24,}\b/i },
];

const ALL_CAPS_WORD_RE = /\b[A-Z]{4,}\b/g;

export function scoreOutboundWarnings(warnings: GuardWarning[]): { score: number; riskLevel: GuardRiskLevel } {
  let score = 0;
  for (const w of warnings) {
    if (w.severity === "high") score += 45;
    else if (w.severity === "medium") score += 20;
    else score += 8;
  }
  const capped = Math.min(100, score);
  let riskLevel: GuardRiskLevel = "low";
  if (warnings.some((w) => w.severity === "high") || capped >= 45) {
    riskLevel = "high";
  } else if (warnings.some((w) => w.severity === "medium") || capped >= 20) {
    riskLevel = "medium";
  }
  return { score: capped, riskLevel };
}

/** Deterministic <5ms pre-send check — safe to run live in browser or on server. */
export function analyzeOutboundRiskDeterministic(input: OutboundRiskInput): OutboundRiskResult {
  const body = (input.body ?? "").trim();
  const subject = (input.subject ?? "").trim();
  const attachmentCount = Math.max(0, Math.floor(input.attachmentCount ?? 0));
  const warnings: GuardWarning[] = [];

  if (
    body.length > 0 &&
    attachmentCount === 0 &&
    ATTACHMENT_MENTION_PATTERNS.some((re) => re.test(body))
  ) {
    warnings.push({
      code: "missing_attachment",
      severity: "medium",
      title: "Possible missing attachment",
      detail: "Your message mentions an attachment, but no file is attached.",
    });
  }

  for (const pattern of SECRET_PATTERNS) {
    if (pattern.re.test(body) || pattern.re.test(subject)) {
      warnings.push({
        code: "secret_leak",
        severity: "high",
        title: `Possible ${pattern.label} in email`,
        detail: "Remove credentials or secrets before sending via email.",
      });
      break;
    }
  }

  if (body.length > 0 && subject.length === 0) {
    warnings.push({
      code: "empty_subject",
      severity: "low",
      title: "Missing subject line",
      detail: "Adding a clear subject helps recipients prioritize your message.",
    });
  }

  const capsWords = body.match(ALL_CAPS_WORD_RE) ?? [];
  const excessiveExclamations = (body.match(/!{3,}/g) ?? []).length > 0;
  if (capsWords.length >= 3 || excessiveExclamations) {
    warnings.push({
      code: "excessive_caps",
      severity: "low",
      title: "Strong emphasis detected",
      detail: "Multiple all-caps words or repeated exclamation marks can read as harsh.",
    });
  }

  const { score, riskLevel } = scoreOutboundWarnings(warnings);
  return {
    score,
    riskLevel,
    warnings,
    aiChecked: false,
  };
}
