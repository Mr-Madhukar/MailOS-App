import { z } from "zod";
import { isValidFutureSchedule } from "../time/presets";

export const RESERVED_BOOKING_SLUGS = new Set([
  "api",
  "api-auth",
  "api-connect",
  "admin",
  "agent",
  "analytics",
  "book",
  "brief",
  "calendar",
  "check-email",
  "corsair",
  "docs",
  "health",
  "inbox",
  "mcp",
  "privacy",
  "queue",
  "ready",
  "settings",
  "sign-in",
  "sign-up",
  "terms",
  "trpc",
  "webhooks",
]);

export const bookingSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{2,40}$/, {
    message: "Slug must be 3-41 lowercase letters, numbers, or hyphens.",
  })
  .refine((slug) => !RESERVED_BOOKING_SLUGS.has(slug), {
    message: "That booking link name is reserved.",
  });

export const bookingSettingsSchema = z.object({
  bookingEnabled: z.boolean(),
  bookingSlug: bookingSlugSchema.nullable().optional(),
  bookingTitle: z.string().trim().max(120).nullable().optional(),
  bookingDurationMinutes: z.number().int().min(15).max(120),
});

export const publicBookingRequestBaseSchema = z.object({
  slug: bookingSlugSchema,
  attendeeName: z.string().trim().min(1).max(100),
  attendeeEmail: z.email(),
  note: z.string().trim().max(500).optional(),
  startIso: z.string().refine((v) => isValidFutureSchedule(v), {
    message: "Selected slot must be in the future.",
  }),
  endIso: z.string().refine((v) => !Number.isNaN(Date.parse(v)), {
    message: "Invalid end time.",
  }),
  timeZone: z.string().trim().max(64).optional(),
});

export const publicBookingRequestSchema = publicBookingRequestBaseSchema.refine(
  (d) => Date.parse(d.endIso) > Date.parse(d.startIso),
  {
    message: "End time must be after start time.",
    path: ["endIso"],
  },
);

export type BookingSettingsDto = z.infer<typeof bookingSettingsSchema>;
export type PublicBookingRequestInput = z.infer<typeof publicBookingRequestSchema>;
