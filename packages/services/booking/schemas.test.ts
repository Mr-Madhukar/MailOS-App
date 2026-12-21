import { describe, expect, it } from "vitest";
import { bookingSlugSchema, publicBookingRequestSchema } from "./schemas";

describe("booking schemas", () => {
  it("accepts valid lowercase slugs and rejects reserved or malformed slugs", () => {
    expect(bookingSlugSchema.safeParse("madhukar-call").success).toBe(true);
    expect(bookingSlugSchema.safeParse("admin").success).toBe(false);
    expect(bookingSlugSchema.safeParse("inbox").success).toBe(false);
    expect(bookingSlugSchema.safeParse("ab").success).toBe(false);
    expect(bookingSlugSchema.safeParse("../secret").success).toBe(false);
  });

  it("validates future booking slot requests with end > start", () => {
    const start = new Date(Date.now() + 3_600_000).toISOString();
    const end = new Date(Date.now() + 5_400_000).toISOString();
    expect(
      publicBookingRequestSchema.safeParse({
        slug: "madhukar",
        attendeeName: "Priya",
        attendeeEmail: "priya@example.com",
        startIso: start,
        endIso: end,
      }).success,
    ).toBe(true);

    expect(
      publicBookingRequestSchema.safeParse({
        slug: "madhukar",
        attendeeName: "Priya",
        attendeeEmail: "priya@example.com",
        startIso: end,
        endIso: start,
      }).success,
    ).toBe(false);
  });
});
