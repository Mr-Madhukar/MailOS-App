import { describe, expect, it } from "vitest";
import {
  getTimePresetOptions,
  isValidFutureSchedule,
  MAX_SCHEDULE_HORIZON_MS,
  resolveTimePreset,
} from "./presets";

describe("time presets", () => {
  it("resolves in_1_hour relative to now", () => {
    const now = new Date("2026-12-21T10:00:00.000Z");
    const target = resolveTimePreset("in_1_hour", now);
    expect(target.getTime() - now.getTime()).toBe(60 * 60 * 1000);
  });

  it("resolves tomorrow_9am to the next day at 9:00 local", () => {
    const now = new Date(2026, 11, 21, 14, 30, 0);
    const target = resolveTimePreset("tomorrow_9am", now);
    expect(target.getDate()).toBe(22);
    expect(target.getHours()).toBe(9);
    expect(target.getMinutes()).toBe(0);
  });

  it("resolves next_monday_9am to the following Monday", () => {
    // Dec 21, 2026 is a Monday -> next Monday is Dec 28
    const now = new Date(2026, 11, 21, 10, 0, 0);
    const target = resolveTimePreset("next_monday_9am", now);
    expect(target.getDay()).toBe(1);
    expect(target.getDate()).toBe(28);
    expect(target.getHours()).toBe(9);
  });

  it("returns 4 preset options all in the future", () => {
    const now = new Date(2026, 11, 21, 10, 0, 0);
    const options = getTimePresetOptions(now);
    expect(options).toHaveLength(4);
    for (const option of options) {
      expect(option.date.getTime()).toBeGreaterThan(now.getTime());
    }
  });

  it("validates future schedules within horizon", () => {
    const now = new Date("2026-12-21T10:00:00.000Z");
    expect(isValidFutureSchedule(new Date(now.getTime() + 60_000), now)).toBe(true);
    expect(isValidFutureSchedule(new Date(now.getTime() - 1000), now)).toBe(false);
    expect(isValidFutureSchedule(new Date(now.getTime() + MAX_SCHEDULE_HORIZON_MS + 1000), now)).toBe(false);
    expect(isValidFutureSchedule("not-a-date", now)).toBe(false);
  });
});
