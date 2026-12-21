import { z } from "zod";
import { TRPCError } from "@trpc/server";
import db, { and, asc, count, eq } from "@repo/database";
import { userSnippetsTable, type SelectUserSnippet } from "@repo/database/schema";
import {
  MAX_SNIPPETS_PER_USER,
  snippetSchema,
  upsertSnippetInputSchema,
} from "@repo/services/snippets/schemas";

import { mapServiceError, protectedProcedure, router } from "../../trpc";
import { generatePath } from "../../utils/path-generator";

const TAGS = ["Snippets"];
const getPath = generatePath("/snippets");

function mapSnippetRow(row: SelectUserSnippet) {
  return {
    id: row.id,
    shortcut: row.shortcut,
    title: row.title,
    body: row.body,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const snippetsRouter = router({
  list: protectedProcedure
    .meta({ openapi: { method: "GET", path: getPath("/"), tags: TAGS } })
    .input(z.object({}))
    .output(z.object({ snippets: z.array(snippetSchema) }))
    .query(async ({ ctx }) => {
      try {
        const rows = await db
          .select()
          .from(userSnippetsTable)
          .where(eq(userSnippetsTable.userId, ctx.user.id))
          .orderBy(asc(userSnippetsTable.shortcut))
          .limit(MAX_SNIPPETS_PER_USER);
        return { snippets: rows.map(mapSnippetRow) };
      } catch (error) {
        mapServiceError(error);
      }
    }),

  upsert: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/upsert"), tags: TAGS } })
    .input(upsertSnippetInputSchema)
    .output(snippetSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        if (input.id) {
          const [updated] = await db
            .update(userSnippetsTable)
            .set({
              shortcut: input.shortcut,
              title: input.title,
              body: input.body,
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(userSnippetsTable.id, input.id),
                eq(userSnippetsTable.userId, ctx.user.id),
              ),
            )
            .returning();

          if (!updated) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Snippet not found." });
          }
          return mapSnippetRow(updated);
        }

        const [existingByShortcut] = await db
          .select({ id: userSnippetsTable.id })
          .from(userSnippetsTable)
          .where(
            and(
              eq(userSnippetsTable.userId, ctx.user.id),
              eq(userSnippetsTable.shortcut, input.shortcut),
            ),
          )
          .limit(1);

        if (!existingByShortcut) {
          const [countRow] = await db
            .select({ value: count() })
            .from(userSnippetsTable)
            .where(eq(userSnippetsTable.userId, ctx.user.id));
          if (Number(countRow?.value ?? 0) >= MAX_SNIPPETS_PER_USER) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: `Maximum of ${MAX_SNIPPETS_PER_USER} snippets reached.`,
            });
          }
        }

        const [saved] = await db
          .insert(userSnippetsTable)
          .values({
            userId: ctx.user.id,
            shortcut: input.shortcut,
            title: input.title,
            body: input.body,
          })
          .onConflictDoUpdate({
            target: [userSnippetsTable.userId, userSnippetsTable.shortcut],
            set: {
              title: input.title,
              body: input.body,
              updatedAt: new Date(),
            },
          })
          .returning();

        if (!saved) {
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Failed to save snippet." });
        }
        return mapSnippetRow(saved);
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
          .delete(userSnippetsTable)
          .where(
            and(
              eq(userSnippetsTable.id, input.id),
              eq(userSnippetsTable.userId, ctx.user.id),
            ),
          )
          .returning({ id: userSnippetsTable.id });
        if (!deleted) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Snippet not found." });
        }
        return { ok: true };
      } catch (error) {
        mapServiceError(error);
      }
    }),
});
