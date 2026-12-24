import { z } from "zod";
import { TRPCError } from "@trpc/server";
import db, { and, desc, eq } from "@repo/database";
import { invoiceRecordsTable } from "@repo/database/schema";

import { mapServiceError, protectedProcedure, router } from "../../trpc";
import { generatePath } from "../../utils/path-generator";

const TAGS = ["Finance"];
const getPath = generatePath("/finance");

export const financeRouter = router({
  listInvoices: protectedProcedure
    .meta({ openapi: { method: "GET", path: getPath("/invoices"), tags: TAGS } })
    .input(z.object({ limit: z.number().int().min(1).max(100).default(50) }).default({ limit: 50 }))
    .output(
      z.object({
        totalCount: z.number().int(),
        invoices: z.array(
          z.object({
            id: z.string(),
            threadId: z.string().nullable(),
            filename: z.string(),
            vendor: z.string(),
            invoiceNumber: z.string().nullable(),
            totalAmount: z.number().nullable(),
            currency: z.string(),
            dueDate: z.string().nullable(),
            confidence: z.number(),
            createdAt: z.string(),
          }),
        ),
      }),
    )
    .query(async ({ ctx, input }) => {
      try {
        const rows = await db
          .select()
          .from(invoiceRecordsTable)
          .where(eq(invoiceRecordsTable.userId, ctx.user.id))
          .orderBy(desc(invoiceRecordsTable.createdAt))
          .limit(input.limit);

        return {
          totalCount: rows.length,
          invoices: rows.map((r) => ({
            id: r.id,
            threadId: r.threadId,
            filename: r.filename,
            vendor: r.vendor,
            invoiceNumber: r.invoiceNumber,
            totalAmount: r.totalAmount ? Number(r.totalAmount) : null,
            currency: r.currency,
            dueDate: r.dueDate ? r.dueDate.toISOString() : null,
            confidence: r.confidence,
            createdAt: r.createdAt.toISOString(),
          })),
        };
      } catch (error) {
        mapServiceError(error);
      }
    }),

  deleteInvoice: protectedProcedure
    .meta({ openapi: { method: "DELETE", path: getPath("/invoices/{id}"), tags: TAGS } })
    .input(z.object({ id: z.uuid() }))
    .output(z.object({ ok: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      try {
        const [deleted] = await db
          .delete(invoiceRecordsTable)
          .where(
            and(eq(invoiceRecordsTable.id, input.id), eq(invoiceRecordsTable.userId, ctx.user.id)),
          )
          .returning({ id: invoiceRecordsTable.id });
        if (!deleted) throw new TRPCError({ code: "NOT_FOUND", message: "Invoice not found." });
        return { ok: true };
      } catch (error) {
        mapServiceError(error);
      }
    }),
});
