"use client";

import { CalendarPlus } from "lucide-react";
import { toast } from "sonner";
import { buildTimeBlockPayload } from "@repo/services/calendar/format-slots";
import { TimePresetPopover } from "~/components/app/time-preset-popover";
import { trpc } from "~/trpc/client";

type TimeBlockButtonProps = Readonly<{
  title: string;
  notes?: string;
  durationMinutes?: number;
  triggerLabel?: string;
  triggerClassName?: string;
  align?: "left" | "right";
}>;

/**
 * Shared Email/Follow-up -> Calendar Time-Block button.
 * Reuses TimePresetPopover from Tier 1 and queues the block via Human-in-the-Loop Queue.
 */
export function TimeBlockButton({
  title,
  notes,
  durationMinutes = 30,
  triggerLabel = "Block 30m",
  triggerClassName = "mailos-btn-ghost",
  align = "right",
}: TimeBlockButtonProps) {
  const utils = trpc.useUtils();
  const queueCalendar = trpc.queue.enqueueCalendar.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.queue.pendingCount.invalidate(),
        utils.queue.list.invalidate(),
      ]);
      toast.success("Time-block added to Queue for approval");
    },
    onError: (e) => toast.error(e.message),
  });

  const handlePickDate = (startDate: Date) => {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const payload = buildTimeBlockPayload({
      title,
      startDate,
      durationMinutes,
      notes,
      timeZone,
    });
    queueCalendar.mutate(payload);
  };

  return (
    <TimePresetPopover
      label={`Block ${durationMinutes} min on calendar`}
      triggerLabel={queueCalendar.isPending ? "Queuing…" : triggerLabel}
      triggerTitle="Time-block this on Calendar (via Queue)"
      triggerClassName={triggerClassName}
      triggerIcon={<CalendarPlus size={14} />}
      disabled={queueCalendar.isPending}
      align={align}
      onPickDate={handlePickDate}
    />
  );
}
