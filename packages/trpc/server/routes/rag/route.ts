import { z } from "zod";
import db, { desc, eq } from "@repo/database";
import { threadMailCacheTable } from "@repo/database/schema";
import { askInboxWithCitations, hybridSearchEmailChunks, indexThreadsIntoRag } from "@repo/services/ai/rag";
import { isEmbeddingsConfigured } from "@repo/services/ai/embeddings";
import { getInboxService, type InboxThread } from "@repo/services/inbox";

import { mapServiceError, protectedProcedure, router } from "../../trpc";
import { generatePath } from "../../utils/path-generator";

const TAGS = ["RAG"];
const getPath = generatePath("/rag");

export const ragRouter = router({
  status: protectedProcedure
    .input(z.object({}))
    .output(z.object({ embeddingsConfigured: z.boolean() }))
    .query(() => ({ embeddingsConfigured: isEmbeddingsConfigured() })),

  searchSemantic: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/search"), tags: TAGS } })
    .input(
      z.object({
        query: z.string().trim().min(2).max(400),
        limit: z.number().int().min(1).max(15).default(6),
      }),
    )
    .output(
      z.object({
        usedVectorSearch: z.boolean(),
        hits: z.array(
          z.object({
            id: z.string(),
            threadId: z.string(),
            subject: z.string().optional(),
            from: z.string().optional(),
            date: z.string().optional(),
            excerpt: z.string(),
            score: z.number(),
          }),
        ),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        const res = await hybridSearchEmailChunks(ctx.user.id, input.query, { limit: input.limit });
        return {
          usedVectorSearch: res.usedVectorSearch,
          hits: res.hits.map((h) => ({
            id: h.id,
            threadId: h.threadId,
            subject: h.subject,
            from: h.from,
            date: h.date,
            excerpt: h.contentText.slice(0, 320),
            score: h.score,
          })),
        };
      } catch (error) {
        mapServiceError(error);
      }
    }),

  askInbox: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/ask"), tags: TAGS } })
    .input(z.object({ question: z.string().trim().min(3).max(400) }))
    .output(
      z.object({
        answer: z.string(),
        usedVectorSearch: z.boolean(),
        retrievedCount: z.number().int(),
        citations: z.array(
          z.object({
            threadId: z.string(),
            subject: z.string(),
            claim: z.string(),
            quote: z.string(),
          }),
        ),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        return await askInboxWithCitations(ctx.user.id, input.question);
      } catch (error) {
        mapServiceError(error);
      }
    }),

  /** On-demand bounded backfill from mail cache (or live Gmail if connected). */
  syncIndex: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/sync"), tags: TAGS } })
    .input(z.object({ limit: z.number().int().min(1).max(20).default(15) }).default({ limit: 15 }))
    .output(z.object({ indexedChunks: z.number().int(), threadsScanned: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      try {
        let threads: InboxThread[] = [];
        try {
          const inbox = getInboxService();
          const status = await inbox.getConnectionStatus(ctx.user.id);
          if (status.gmail === "connected") {
            const listed = await inbox.listThreads(ctx.user.id, { maxResults: input.limit });
            threads = listed.threads;
          }
        } catch {
          // Fall back to cached threads (works for demo & offline cache!)
        }

        if (threads.length === 0) {
          const cached = await db
            .select()
            .from(threadMailCacheTable)
            .where(eq(threadMailCacheTable.userId, ctx.user.id))
            .orderBy(desc(threadMailCacheTable.lastMessageAt))
            .limit(input.limit);
          threads = cached.map((row) => ({
            id: row.threadId,
            snippet: row.snippet ?? "",
            subject: row.subject ?? undefined,
            from: row.fromAddress ?? undefined,
            fromName: row.fromName ?? undefined,
            date: row.lastMessageAt?.toISOString(),
            category: (row.category as InboxThread["category"]) ?? undefined,
          }));
        }

        const indexedChunks = await indexThreadsIntoRag(ctx.user.id, threads);
        return { indexedChunks, threadsScanned: threads.length };
      } catch (error) {
        mapServiceError(error);
      }
    }),
});
