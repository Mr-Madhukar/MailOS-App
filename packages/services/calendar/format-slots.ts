/**
 * Shared formatting and time-block payload builders for Calendar + Compose + Brief.
 * Pure functions — safe on both client and server with zero duplication.
 */

export type SlotLabelItem = {
  startIso: string;
  endIso: string;
  label: string;
};

/** Formats free meeting slots into clean plain text suitable for pasting into email replies. */
export function formatSlotsText(slots: SlotLabelItem[], intro?: string): string {
  if (slots.length === 0) return "";
  const lines = slots.slice(0, 5).map((slot) => `• ${slot.label}`);
  const header = intro?.trim() || "Here are a few times that work on my end:";
  return `${header}\n${lines.join("\n")}\n\nLet me know which works best for you.`;
}

/** Builds a Queue calendar_invite payload for time-blocking an email or follow-up. */
export function buildTimeBlockPayload(input: {
  title: string;
  startDate: Date;
  durationMinutes?: number;
  notes?: string;
  timeZone?: string;
}) {
  const duration = Math.max(15, Math.min(240, input.durationMinutes ?? 30));
  const endDate = new Date(input.startDate.getTime() + duration * 60 * 1000);
  const cleanTitle = input.title.trim().slice(0, 180) || "Focus block";

  return {
    calendar: {
      summary: cleanTitle.startsWith("Focus:") ? cleanTitle : `Focus: ${cleanTitle}`,
      description: input.notes?.trim().slice(0, 2000) || undefined,
      startDateTime: input.startDate.toISOString(),
      endDateTime: endDate.toISOString(),
      timeZone: input.timeZone || undefined,
    },
    title: `Time-block: ${cleanTitle}`.slice(0, 200),
    preview: `${duration} min · ${input.startDate.toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    })}`,
  };
}
