import { z } from "zod";
import { TRPCError } from "@trpc/server";
import db, { eq } from "@repo/database";
import { usersTable } from "@repo/database/schema";
import {
  bookingSettingsSchema,
  bookingSlugSchema,
  publicBookingRequestBaseSchema,
} from "@repo/services/booking/schemas";
import { findMeetingSlots } from "@repo/services/ai/meeting-slots";
import { checkDistributedRateLimit } from "@repo/services/cache/rate-limit";
import { getQueueService } from "@repo/services/queue";
import { getClientIp } from "@repo/services/auth/turnstile";

import { mapServiceError, protectedProcedure, publicProcedure, router } from "../../trpc";
import { generatePath } from "../../utils/path-generator";

const TAGS = ["Booking"];
const getPath = generatePath("/booking");

export const bookingRouter = router({
  getSettings: protectedProcedure
    .meta({ openapi: { method: "GET", path: getPath("/settings"), tags: TAGS } })
    .input(z.object({}))
    .output(bookingSettingsSchema)
    .query(async ({ ctx }) => {
      try {
        const [user] = await db
          .select({
            bookingEnabled: usersTable.bookingEnabled,
            bookingSlug: usersTable.bookingSlug,
            bookingTitle: usersTable.bookingTitle,
            bookingDurationMinutes: usersTable.bookingDurationMinutes,
          })
          .from(usersTable)
          .where(eq(usersTable.id, ctx.user.id))
          .limit(1);

        return {
          bookingEnabled: user?.bookingEnabled ?? false,
          bookingSlug: user?.bookingSlug ?? null,
          bookingTitle: user?.bookingTitle ?? null,
          bookingDurationMinutes: user?.bookingDurationMinutes ?? 30,
        };
      } catch (error) {
        mapServiceError(error);
      }
    }),

  updateSettings: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/settings"), tags: TAGS } })
    .input(bookingSettingsSchema)
    .output(bookingSettingsSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        if (input.bookingEnabled && !input.bookingSlug) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Choose a booking link slug before enabling your public page.",
          });
        }

        if (input.bookingSlug) {
          const [taken] = await db
            .select({ id: usersTable.id })
            .from(usersTable)
            .where(eq(usersTable.bookingSlug, input.bookingSlug))
            .limit(1);
          if (taken && taken.id !== ctx.user.id) {
            throw new TRPCError({
              code: "CONFLICT",
              message: "That booking link is already taken.",
            });
          }
        }

        const [updated] = await db
          .update(usersTable)
          .set({
            bookingEnabled: input.bookingEnabled,
            bookingSlug: input.bookingSlug ?? null,
            bookingTitle: input.bookingTitle ?? null,
            bookingDurationMinutes: input.bookingDurationMinutes,
          })
          .where(eq(usersTable.id, ctx.user.id))
          .returning({
            bookingEnabled: usersTable.bookingEnabled,
            bookingSlug: usersTable.bookingSlug,
            bookingTitle: usersTable.bookingTitle,
            bookingDurationMinutes: usersTable.bookingDurationMinutes,
          });

        if (!updated) {
          throw new TRPCError({ code: "NOT_FOUND", message: "User not found." });
        }
        return updated;
      } catch (error) {
        mapServiceError(error);
      }
    }),

  /** Public read-only booking availability — never exposes email, userId, or private event titles. */
  getPublicPage: publicProcedure
    .meta({ openapi: { method: "GET", path: getPath("/public/{slug}"), tags: TAGS } })
    .input(
      z.object({
        slug: bookingSlugSchema,
        timeZone: z.string().trim().max(64).optional(),
      }),
    )
    .output(
      z.object({
        displayName: z.string(),
        title: z.string(),
        durationMinutes: z.number().int(),
        calendarConnected: z.boolean(),
        slots: z.array(
          z.object({
            startIso: z.string(),
            endIso: z.string(),
            label: z.string(),
          }),
        ),
      }),
    )
    .query(async ({ input }) => {
      try {
        const [owner] = await db
          .select({
            id: usersTable.id,
            displayName: usersTable.displayName,
            fullName: usersTable.fullName,
            bookingEnabled: usersTable.bookingEnabled,
            bookingTitle: usersTable.bookingTitle,
            bookingDurationMinutes: usersTable.bookingDurationMinutes,
          })
          .from(usersTable)
          .where(eq(usersTable.bookingSlug, input.slug))
          .limit(1);

        if (!owner || !owner.bookingEnabled) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Booking page not found." });
        }

        const result = await findMeetingSlots({
          tenantId: owner.id,
          durationMinutes: owner.bookingDurationMinutes,
          timeZone: input.timeZone || "UTC",
        });

        return {
          displayName: owner.displayName || owner.fullName || "MailOS User",
          title: owner.bookingTitle || `${owner.bookingDurationMinutes}-minute meeting`,
          durationMinutes: owner.bookingDurationMinutes,
          calendarConnected: result.calendarConnected,
          slots: result.slots,
        };
      } catch (error) {
        mapServiceError(error);
      }
    }),

  /** Public slot request — rate-limited and gated through the owner's approval Queue. */
  requestSlot: publicProcedure
    .meta({ openapi: { method: "POST", path: getPath("/public/request"), tags: TAGS } })
    .input(publicBookingRequestBaseSchema)
    .output(z.object({ ok: z.boolean(), message: z.string() }))
    .mutation(async ({ ctx, input }) => {
      try {
        const ip = getClientIp(ctx.req) ?? "unknown";
        const limit = await checkDistributedRateLimit(`booking:${ip}`, 10, 10 * 60_000);
        if (!limit.allowed) {
          throw new TRPCError({
            code: "TOO_MANY_REQUESTS",
            message: "Too many booking requests. Please try again later.",
          });
        }

        const [owner] = await db
          .select({
            id: usersTable.id,
            bookingEnabled: usersTable.bookingEnabled,
            bookingTitle: usersTable.bookingTitle,
          })
          .from(usersTable)
          .where(eq(usersTable.bookingSlug, input.slug))
          .limit(1);

        if (!owner || !owner.bookingEnabled) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Booking page not found." });
        }

        const durationMs = Date.parse(input.endIso) - Date.parse(input.startIso);
        if (durationMs < 15 * 60_000 || durationMs > 180 * 60_000) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Meeting duration must be between 15 and 180 minutes.",
          });
        }

        const queue = getQueueService();
        await queue.enqueueCalendarInvite(
          owner.id,
          {
            calendar: {
              summary: `${owner.bookingTitle || "Meeting"} with ${input.attendeeName}`,
              description: input.note
                ? `Requested via MailOS booking link.\n\nNote: ${input.note}`
                : "Requested via MailOS booking link.",
              startDateTime: input.startIso,
              endDateTime: input.endIso,
              timeZone: input.timeZone,
              attendeeEmails: [input.attendeeEmail],
            },
            title: `Booking request: ${input.attendeeName}`,
            preview: `${input.attendeeEmail} · ${new Date(input.startIso).toLocaleString()}`,
          },
          { origin: "calendar" },
        );

        return {
          ok: true,
          message: "Request sent! You'll receive a calendar invite once confirmed.",
        };
      } catch (error) {
        mapServiceError(error);
      }
    }),
});
