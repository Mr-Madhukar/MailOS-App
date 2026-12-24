import { z } from "zod";
import { TRPCError } from "@trpc/server";
import db, { desc, eq } from "@repo/database";
import { threadMailCacheTable } from "@repo/database/schema";
import {
  extractCommitmentsFromThreads,
  listCommitments,
  setCommitmentStatus,
} from "@repo/services/ai/commitments";
import type { InboxThread } from "@repo/services/inbox";

import { mapServiceError, protectedProcedure, router } from "../../trpc";
import { generatePath } from "../../utils/path-generator";

const TAGS = ["Commitments"];
const getPath = generatePath("/commitments");

const commitmentOutput = z.object({
  id: z.string(),
  threadId: z.string(),
  messageId: z.string(),
  direction: z.enum(["owed_by_me", "owed_to_me"]),
  counterparty: z.string(),
  summary: z.string(),
  dueDate: z.string().nullable(),
  confidence: z.number(),
  status: z.enum(["open", "done", "dismissed"]),
});

function mapRow(row: Awaited<ReturnType<typeof listCommitments>>[number]) {
  return {
    id: row.id,
    threadId: row.threadId,
    messageId: row.messageId,
    direction: row.direction,
    counterparty: row.counterparty,
    summary: row.summary,
    dueDate: row.dueDate ? row.dueDate.toISOString() : null,
    confidence: row.confidence,
    status: row.status,
  };
}

export const commitmentsRouter = router({
  list: protectedProcedure
    .meta({ openapi: { method: "GET", path: getPath("/"), tags: TAGS } })
    .input(
      z
        .object({
          status: z.enum(["open", "done", "dismissed"]).default("open"),
          limit: z.number().int().min(1).max(100).default(30),
        })
        .default({ status: "open", limit: 30 }),
    )
    .output(z.object({ items: z.array(commitmentOutput) }))
    .query(async ({ ctx, input }) => {
      try {
        const rows = await listCommitments(ctx.user.id, input.status, input.limit);
        return { items: rows.map(mapRow) };
      } catch (error) {
        mapServiceError(error);
      }
    }),

  updateStatus: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/{id}/status"), tags: TAGS } })
    .input(
      z.object({
        id: z.uuid(),
        status: z.enum(["open", "done", "dismissed"]),
      }),
    )
    .output(commitmentOutput)
    .mutation(async ({ ctx, input }) => {
      try {
        const updated = await setCommitmentStatus(ctx.user.id, input.id, input.status);
        if (!updated) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Commitment not found." });
        }
        return mapRow(updated);
      } catch (error) {
        mapServiceError(error);
      }
    }),

  /** Scans recent cached emails on demand (works for demo & connected inboxes). */
  scanRecent: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/scan"), tags: TAGS } })
    .input(z.object({ limit: z.number().int().min(1).max(10).default(10) }).default({ limit: 10 }))
    .output(z.object({ extracted: z.number().int(), scanned: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      try {
        const cached = await db
          .select()
          .from(threadMailCacheTable)
          .where(eq(threadMailCacheTable.userId, ctx.user.id))
          .orderBy(desc(threadMailCacheTable.lastMessageAt))
          .limit(input.limit);

        const threads: InboxThread[] = cached.map((row) => ({
          id: row.threadId,
          messageId: row.threadId,
          snippet: row.snippet ?? "",
          subject: row.subject ?? undefined,
          from: row.fromAddress ?? undefined,
          fromName: row.fromName ?? undefined,
          date: row.lastMessageAt?.toISOString(),
        }));

        const extracted = await extractCommitmentsFromThreads(ctx.user.id, threads);
        return { extracted, scanned: threads.length };
      } catch (error) {
        mapServiceError(error);
      }
    }),
});
