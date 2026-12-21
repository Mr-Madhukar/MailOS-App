/**
 * Executes enabled user_mail_rules against newly synced inbox threads.
 * Safe & non-blocking — called from webhooks after inbox refresh.
 */
import db, { and, eq } from "@repo/database";
import { userMailRulesTable } from "@repo/database/schema";
import { logger } from "@repo/logger";
import { getInboxService, type InboxThread } from "@repo/services/inbox";
import { evaluateRuleConditions } from "@repo/services/rules/engine";
import { mailCache } from "./mail-cache";

export async function applyMailRulesForTenant(
  tenantId: string,
  threads: InboxThread[],
): Promise<number> {
  if (threads.length === 0) return 0;

  const rules = await db
    .select()
    .from(userMailRulesTable)
    .where(and(eq(userMailRulesTable.userId, tenantId), eq(userMailRulesTable.enabled, true)));

  if (rules.length === 0) return 0;

  const inbox = getInboxService();
  let matchedCount = 0;

  for (const thread of threads) {
    for (const rule of rules) {
      if (!evaluateRuleConditions(rule.conditions, thread)) continue;
      matchedCount += 1;

      try {
        if (rule.actions.applyLabelName) {
          const labelId = await inbox.ensureLabel(tenantId, rule.actions.applyLabelName);
          await inbox.applyLabel(tenantId, thread.id, labelId);
        }
        if (rule.actions.star) {
          await inbox.starThread(tenantId, thread.id);
        }
        if (rule.actions.markRead) {
          await inbox.markThreadRead(tenantId, thread.id);
        }
        if (rule.actions.archive) {
          await inbox.archiveThread(tenantId, thread.id);
        }
        if (rule.actions.markCategory) {
          await mailCache.upsertMany(tenantId, [
            { threadId: thread.id, category: rule.actions.markCategory },
          ]);
        }
      } catch (error) {
        logger.warn("mail-rules.apply_failed", {
          tenantId,
          ruleId: rule.id,
          threadId: thread.id,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  return matchedCount;
}
