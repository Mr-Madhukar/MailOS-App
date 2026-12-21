import { describe, expect, it } from "vitest";
import { buildTimeBlockPayload, formatSlotsText } from "./format-slots";

describe("calendar slot formatting and time-block builder", () => {
  it("formats free meeting slots cleanly", () => {
    const text = formatSlotsText([
      { startIso: "2026-12-22T09:00:00Z", endIso: "2026-12-22T09:30:00Z", label: "Tue, Dec 22, 9:00 AM" },
      { startIso: "2026-12-23T11:00:00Z", endIso: "2026-12-23T11:30:00Z", label: "Wed, Dec 23, 11:00 AM" },
    ]);
    expect(text).toContain("• Tue, Dec 22, 9:00 AM");
    expect(text).toContain("• Wed, Dec 23, 11:00 AM");
    expect(formatSlotsText([])).toBe("");
  });

  it("builds clamped time-block payloads prefixed with Focus:", () => {
    const start = new Date("2026-12-22T10:00:00.000Z");
    const result = buildTimeBlockPayload({
      title: "Review Q1 contract",
      startDate: start,
      durationMinutes: 45,
      notes: "Check redlines",
    });
    expect(result.calendar.summary).toBe("Focus: Review Q1 contract");
    expect(Date.parse(result.calendar.endDateTime) - Date.parse(result.calendar.startDateTime)).toBe(
      45 * 60 * 1000,
    );
    expect(result.calendar.description).toBe("Check redlines");
  });
});
