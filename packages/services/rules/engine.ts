/**
 * Deterministic Plain-English Mail Auto-Triage Rules engine.
 * Zero eval, zero arbitrary regex (immune to ReDoS).
 */
import { z } from "zod";
import { THREAD_CATEGORIES, type ThreadCategory } from "../inbox/classify-thread";

export const MAX_MAIL_RULES_PER_USER = 50;

export const mailRuleConditionsSchema = z.object({
  fromIncludes: z.string().trim().min(1).max(120).optional(),
  subjectIncludes: z.string().trim().min(1).max(120).optional(),
  keyword: z.string().trim().min(1).max(120).optional(),
  hasUnsubscribe: z.boolean().optional(),
  category: z.enum(THREAD_CATEGORIES).optional(),
});

export const mailRuleActionsSchema = z.object({
  archive: z.boolean().optional(),
  markRead: z.boolean().optional(),
  star: z.boolean().optional(),
  applyLabelName: z.string().trim().min(1).max(60).optional(),
  markCategory: z.enum(THREAD_CATEGORIES).optional(),
});

export const mailRuleSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(120),
  plainText: z.string().trim().min(3).max(400),
  conditions: mailRuleConditionsSchema,
  actions: mailRuleActionsSchema,
  enabled: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type MailRuleConditions = z.infer<typeof mailRuleConditionsSchema>;
export type MailRuleActions = z.infer<typeof mailRuleActionsSchema>;
export type MailRuleDto = z.infer<typeof mailRuleSchema>;

export type EvaluatableThread = {
  id: string;
  from?: string;
  fromName?: string;
  subject?: string;
  snippet?: string;
  category?: ThreadCategory;
  hasUnsubscribe?: boolean;
};

export function hasAtLeastOneCondition(conditions: MailRuleConditions): boolean {
  return Boolean(
    conditions.fromIncludes ||
      conditions.subjectIncludes ||
      conditions.keyword ||
      conditions.hasUnsubscribe !== undefined ||
      conditions.category,
  );
}

export function hasAtLeastOneAction(actions: MailRuleActions): boolean {
  return Boolean(
    actions.archive ||
      actions.markRead ||
      actions.star ||
      actions.applyLabelName ||
      actions.markCategory,
  );
}

export function evaluateRuleConditions(
  conditions: MailRuleConditions,
  thread: EvaluatableThread,
): boolean {
  if (!hasAtLeastOneCondition(conditions)) return false;

  const fromText = `${thread.from ?? ""} ${thread.fromName ?? ""}`.toLowerCase();
  const subjectText = (thread.subject ?? "").toLowerCase();
  const combined = `${fromText} ${subjectText} ${(thread.snippet ?? "").toLowerCase()}`;

  if (conditions.fromIncludes && !fromText.includes(conditions.fromIncludes.toLowerCase())) {
    return false;
  }
  if (conditions.subjectIncludes && !subjectText.includes(conditions.subjectIncludes.toLowerCase())) {
    return false;
  }
  if (conditions.keyword && !combined.includes(conditions.keyword.toLowerCase())) {
    return false;
  }
  if (
    conditions.hasUnsubscribe !== undefined &&
    Boolean(thread.hasUnsubscribe) !== conditions.hasUnsubscribe
  ) {
    return false;
  }
  if (conditions.category && thread.category !== conditions.category) {
    return false;
  }

  return true;
}

/**
 * Deterministic natural-language parser for common English mail triage rules.
 * Examples:
 *  - "When Stripe sends an invoice, label Finance and archive"
 *  - "If from newsletter or unsubscribe, mark read and archive"
 *  - "Emails with subject urgent should be starred"
 */
export function parsePlainEnglishRuleDeterministic(input: string): {
  name: string;
  conditions: MailRuleConditions;
  actions: MailRuleActions;
} | null {
  const raw = input.trim();
  if (raw.length < 5) return null;
  const lower = raw.toLowerCase();

  const conditions: MailRuleConditions = {};
  const actions: MailRuleActions = {};

  const fromMatch = /(?:from|when)\s+(?:sender\s+)?["']?([a-z0-9@._-]{2,60})["']?(?:\s+sends|\s+emails|\s|,|$)/i.exec(raw);
  const stopWords = new Set(["a", "an", "the", "any", "all", "emails", "mail", "message", "messages", "subject", "newsletter", "newsletters", "if", "it"]);
  if (fromMatch?.[1] && !stopWords.has(fromMatch[1].toLowerCase())) {
    conditions.fromIncludes = fromMatch[1].trim();
  }

  const subjectMatch = /subject\s+(?:contains?|includes?|has|with)?\s*["']?([a-z0-9 _-]{2,60}?)["']?(?:\s+then|\s+and|\s+label|\s+archive|\s+mark|\s+star|,|$)/i.exec(raw);
  if (subjectMatch?.[1]) {
    conditions.subjectIncludes = subjectMatch[1].trim();
  }

  if (/\b(newsletter|newsletters|unsubscribe|mailing list)\b/i.test(lower)) {
    conditions.hasUnsubscribe = true;
  }
  if (/\b(invoice|receipt|billing)\b/i.test(lower)) {
    conditions.keyword = conditions.keyword ?? (lower.includes("invoice") ? "invoice" : lower.includes("receipt") ? "receipt" : "billing");
    if (!actions.markCategory) actions.markCategory = "finance";
  }

  if (/\barchive\b/i.test(lower)) actions.archive = true;
  if (/\bmark(?:\s+as)?\s+read\b/i.test(lower)) actions.markRead = true;
  if (/\bstar(?:red)?\b/i.test(lower)) actions.star = true;

  const labelMatch = /\blabel(?:\s+as|\s+it|\s+with)?\s+["']?([A-Za-z0-9/_-]{2,40})["']?/i.exec(raw);
  if (labelMatch?.[1]) {
    actions.applyLabelName = labelMatch[1].trim();
    const lc = actions.applyLabelName.toLowerCase();
    if (THREAD_CATEGORIES.includes(lc as ThreadCategory)) {
      actions.markCategory = lc as ThreadCategory;
    }
  }

  if (!hasAtLeastOneCondition(conditions) || !hasAtLeastOneAction(actions)) {
    return null;
  }

  return {
    name: raw.slice(0, 80),
    conditions,
    actions,
  };
}
