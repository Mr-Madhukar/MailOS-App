/**
 * Shared time preset calculations for both Snooze and Scheduled Send ("Send Later").
 * Pure functions — safe to import on both server and client with zero duplication.
 */

export const TIME_PRESET_IDS = [
  "in_1_hour",
  "later_today",
  "tomorrow_9am",
  "next_monday_9am",
] as const;

export type TimePresetId = (typeof TIME_PRESET_IDS)[number];

export type TimePresetOption = {
  id: TimePresetId;
  label: string;
  hint: string;
  date: Date;
};

/** Default undo-send buffer window in seconds. */
export const DEFAULT_UNDO_SEND_SECONDS = 15;
export const MAX_UNDO_SEND_SECONDS = 60;
/** Maximum allowed scheduling horizon (180 days). */
export const MAX_SCHEDULE_HORIZON_MS = 180 * 24 * 60 * 60 * 1000;

function setLocalTime(base: Date, hours: number, minutes = 0): Date {
  const next = new Date(base);
  next.setHours(hours, minutes, 0, 0);
  return next;
}

export function resolveTimePreset(preset: TimePresetId, now: Date = new Date()): Date {
  switch (preset) {
    case "in_1_hour":
      return new Date(now.getTime() + 60 * 60 * 1000);
    case "later_today": {
      const target = setLocalTime(now, 18, 0);
      if (target.getTime() <= now.getTime() + 15 * 60 * 1000) {
        return new Date(now.getTime() + 2 * 60 * 60 * 1000);
      }
      return target;
    }
    case "tomorrow_9am": {
      const tomorrow = setLocalTime(now, 9, 0);
      tomorrow.setDate(tomorrow.getDate() + 1);
      return tomorrow;
    }
    case "next_monday_9am": {
      const monday = setLocalTime(now, 9, 0);
      const day = monday.getDay();
      const daysUntilMonday = day === 0 ? 1 : 8 - day;
      monday.setDate(monday.getDate() + daysUntilMonday);
      return monday;
    }
  }
}

export function getTimePresetOptions(now: Date = new Date()): TimePresetOption[] {
  const formatTime = (date: Date) =>
    date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const formatDayTime = (date: Date) =>
    date.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }) +
    `, ${formatTime(date)}`;

  const inOneHour = resolveTimePreset("in_1_hour", now);
  const laterToday = resolveTimePreset("later_today", now);
  const tomorrow = resolveTimePreset("tomorrow_9am", now);
  const nextMonday = resolveTimePreset("next_monday_9am", now);

  return [
    { id: "in_1_hour", label: "In 1 hour", hint: formatTime(inOneHour), date: inOneHour },
    { id: "later_today", label: "Later today", hint: formatTime(laterToday), date: laterToday },
    { id: "tomorrow_9am", label: "Tomorrow morning", hint: formatDayTime(tomorrow), date: tomorrow },
    { id: "next_monday_9am", label: "Next Monday", hint: formatDayTime(nextMonday), date: nextMonday },
  ];
}

export function isValidFutureSchedule(isoOrDate: string | Date, now: Date = new Date()): boolean {
  const target = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  const ms = target.getTime();
  if (Number.isNaN(ms)) return false;
  return ms > now.getTime() && ms <= now.getTime() + MAX_SCHEDULE_HORIZON_MS;
}

export function formatScheduledLabel(iso?: string): string {
  if (!iso) return "";
  const target = new Date(iso);
  if (Number.isNaN(target.getTime())) return "";
  const diffSec = Math.round((target.getTime() - Date.now()) / 1000);
  if (diffSec > 0 && diffSec <= 90) {
    return `in ${diffSec}s`;
  }
  return target.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
