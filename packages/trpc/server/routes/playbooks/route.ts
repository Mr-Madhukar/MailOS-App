import { z } from "zod";
import { TRPCError } from "@trpc/server";
import db, { and, desc, eq } from "@repo/database";
import { agentPlaybooksTable, type SelectAgentPlaybook } from "@repo/database/schema";
import { getMissedFollowUps } from "@repo/services/ai/missed-followups";
import { getQueueService } from "@repo/services/queue";
import { buildTimeBlockPayload } from "@repo/services/calendar/format-slots";

import { mapServiceError, protectedProcedure, router } from "../../trpc";
import { generatePath } from "../../utils/path-generator";

const TAGS = ["Playbooks"];
const getPath = generatePath("/playbooks");

const playbookSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  triggerKind: z.enum(["sent_no_reply"]),
  waitDays: z.number().int(),
  actionKind: z.enum(["queue_followup_draft", "queue_calendar_block"]),
  enabled: z.boolean(),
  lastRunAt: z.string().nullable(),
  createdAt: z.string(),
});

function mapPlaybook(row: SelectAgentPlaybook) {
  return {
    id: row.id,
    name: row.name,
    triggerKind: row.triggerKind,
    waitDays: row.waitDays,
    actionKind: row.actionKind,
    enabled: row.enabled,
    lastRunAt: row.lastRunAt ? row.lastRunAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Shared runner reused by both manual `runNow` and background `playbook-runner` job. */
export async function executePlaybookForTenant(
  tenantId: string,
  playbook: SelectAgentPlaybook,
): Promise<number> {
  const followUps = await getMissedFollowUps({ tenantId, timeZone: "UTC" });
  const eligible = followUps.filter((item) => item.daysAgo >= playbook.waitDays).slice(0, 5);
  if (eligible.length === 0) return 0;

  const queue = getQueueService();
  let queued = 0;

  for (const item of eligible) {
    if (playbook.actionKind === "queue_calendar_block") {
      const startDate = new Date(Date.now() + 2 * 3_600_000);
      await queue.enqueueCalendarInvite(
        tenantId,
        buildTimeBlockPayload({
          title: `Follow up: ${item.eventSummary}`,
          startDate,
          durationMinutes: 30,
          notes: item.suggestedSubject,
          timeZone: "UTC",
        }),
        { origin: "calendar" },
      );
      queued += 1;
      continue;
    }

    const firstRecipient = item.attendeeEmails[0];
    if (!firstRecipient) continue;
    const body = `Hi,\n\nChecking back in on "${item.eventSummary}" from ${item.daysAgo} days ago. Let me know if you'd like to continue or pick a time.\n\nBest,`;
    await queue.enqueueEmail(
      tenantId,
      {
        mode: "draft",
        email: {
          to: firstRecipient,
          subject: item.suggestedSubject,
          body,
        },
        title: `Playbook follow-up: ${item.eventSummary}`.slice(0, 200),
        preview: body.slice(0, 240),
      },
      { origin: "agent" },
    );
    queued += 1;
  }

  await db
    .update(agentPlaybooksTable)
    .set({ lastRunAt: new Date(), updatedAt: new Date() })
    .where(and(eq(agentPlaybooksTable.id, playbook.id), eq(agentPlaybooksTable.userId, tenantId)));

  return queued;
}

export const playbooksRouter = router({
  list: protectedProcedure
    .meta({ openapi: { method: "GET", path: getPath("/"), tags: TAGS } })
    .input(z.object({}))
    .output(z.object({ playbooks: z.array(playbookSchema) }))
    .query(async ({ ctx }) => {
      try {
        const rows = await db
          .select()
          .from(agentPlaybooksTable)
          .where(eq(agentPlaybooksTable.userId, ctx.user.id))
          .orderBy(desc(agentPlaybooksTable.createdAt))
          .limit(20);
        return { playbooks: rows.map(mapPlaybook) };
      } catch (error) {
        mapServiceError(error);
      }
    }),

  create: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/"), tags: TAGS } })
    .input(
      z.object({
        name: z.string().trim().min(3).max(120),
        waitDays: z.number().int().min(1).max(30).default(3),
        actionKind: z
          .enum(["queue_followup_draft", "queue_calendar_block"])
          .default("queue_followup_draft"),
      }),
    )
    .output(playbookSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        const [created] = await db
          .insert(agentPlaybooksTable)
          .values({
            userId: ctx.user.id,
            name: input.name,
            triggerKind: "sent_no_reply",
            waitDays: input.waitDays,
            actionKind: input.actionKind,
            enabled: true,
          })
          .returning();
        if (!created) {
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not save playbook." });
        }
        return mapPlaybook(created);
      } catch (error) {
        mapServiceError(error);
      }
    }),

  toggle: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/{id}/toggle"), tags: TAGS } })
    .input(z.object({ id: z.uuid(), enabled: z.boolean() }))
    .output(playbookSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        const [updated] = await db
          .update(agentPlaybooksTable)
          .set({ enabled: input.enabled, updatedAt: new Date() })
          .where(
            and(
              eq(agentPlaybooksTable.id, input.id),
              eq(agentPlaybooksTable.userId, ctx.user.id),
            ),
          )
          .returning();
        if (!updated) throw new TRPCError({ code: "NOT_FOUND", message: "Playbook not found." });
        return mapPlaybook(updated);
      } catch (error) {
        mapServiceError(error);
      }
    }),

  delete: protectedProcedure
    .meta({ openapi: { method: "DELETE", path: getPath("/{id}"), tags: TAGS } })
    .input(z.object({ id: z.uuid() }))
    .output(z.object({ ok: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      try {
        const [deleted] = await db
          .delete(agentPlaybooksTable)
          .where(
            and(
              eq(agentPlaybooksTable.id, input.id),
              eq(agentPlaybooksTable.userId, ctx.user.id),
            ),
          )
          .returning({ id: agentPlaybooksTable.id });
        if (!deleted) throw new TRPCError({ code: "NOT_FOUND", message: "Playbook not found." });
        return { ok: true };
      } catch (error) {
        mapServiceError(error);
      }
    }),

  runNow: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/{id}/run"), tags: TAGS } })
    .input(z.object({ id: z.uuid() }))
    .output(z.object({ queuedCount: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      try {
        const [playbook] = await db
          .select()
          .from(agentPlaybooksTable)
          .where(
            and(
              eq(agentPlaybooksTable.id, input.id),
              eq(agentPlaybooksTable.userId, ctx.user.id),
            ),
          )
          .limit(1);
        if (!playbook) throw new TRPCError({ code: "NOT_FOUND", message: "Playbook not found." });
        const queuedCount = await executePlaybookForTenant(ctx.user.id, playbook);
        return { queuedCount };
      } catch (error) {
        mapServiceError(error);
      }
    }),
});
