"use client";

import { useCallback, useEffect } from "react";
import { CalendarClock, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { formatSlotsText } from "@repo/services/calendar/format-slots";
import { parseRecipientAddress, singleRecipientSchema } from "@repo/services/validation/email";
import { trpc } from "~/trpc/client";

type InsertFreeSlotsButtonProps = Readonly<{
  attendeeEmail?: string;
  context?: string;
  durationMinutes?: number;
  disabled?: boolean;
  onInsert: (text: string) => void;
}>;

/**
 * Shared "Insert Free Slots" button (Cmd/Ctrl+. shortcut) reused in Compose & Reply.
 * Calls findMeetingSlots and formats clean availability text into the draft.
 */
export function InsertFreeSlotsButton({
  attendeeEmail,
  context,
  durationMinutes = 30,
  disabled = false,
  onInsert,
}: InsertFreeSlotsButtonProps) {
  const findSlots = trpc.ai.findMeetingSlots.useMutation({
    onSuccess: (res) => {
      if (!res.calendarConnected) {
        toast.message("Connect Google Calendar in Settings to insert free slots.");
        return;
      }
      if (res.slots.length === 0) {
        toast.message(res.note ?? "No open meeting slots found in the next 7 days.");
        return;
      }
      onInsert(formatSlotsText(res.slots));
      toast.success(`Inserted ${res.slots.length} free slot${res.slots.length === 1 ? "" : "s"}`);
    },
    onError: (e) => toast.error(e.message),
  });

  const handleTrigger = useCallback(() => {
    if (disabled || findSlots.isPending) return;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const parsedEmail = attendeeEmail ? parseRecipientAddress(attendeeEmail) : "";
    const validEmail = parsedEmail && singleRecipientSchema.safeParse(parsedEmail).success;
    findSlots.mutate({
      durationMinutes,
      timeZone: tz,
      ...(validEmail ? { attendeeEmail: parsedEmail } : {}),
      ...(context?.trim() ? { context: context.trim().slice(0, 180) } : {}),
    });
  }, [disabled, findSlots, durationMinutes, attendeeEmail, context]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "." && !disabled) {
        event.preventDefault();
        handleTrigger();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [disabled, handleTrigger]);

  return (
    <button
      type="button"
      className="mailos-btn-ghost"
      disabled={disabled || findSlots.isPending}
      title="Insert free calendar slots (Ctrl+.)"
      onClick={handleTrigger}
    >
      {findSlots.isPending ? <Loader2 size={13} className="mailos-spin" /> : <CalendarClock size={13} />}
      <span>Free slots</span>
      <kbd className="mailos-kbd-hint" aria-hidden="true">Ctrl+.</kbd>
    </button>
  );
}
