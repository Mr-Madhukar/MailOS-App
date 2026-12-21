"use client";

import { useCallback } from "react";
import { toast } from "sonner";
import { DEFAULT_UNDO_SEND_SECONDS } from "@repo/services/time/presets";
import { trpc } from "~/trpc/client";

/**
 * Shared Undo Send hook reused across Inbox and Queue.
 * Holds email_send / draft_send items in a server-side `scheduled` buffer for
 * DEFAULT_UNDO_SEND_SECONDS and shows a toast with an Undo action.
 */
export function useUndoSend() {
  const utils = trpc.useUtils();

  const cancelScheduled = trpc.queue.cancelScheduled.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.queue.list.invalidate(),
        utils.queue.pendingCount.invalidate(),
      ]);
      toast.success("Send cancelled — item returned to Queue.");
    },
    onError: (e) => toast.error(e.message),
  });

  const showUndoToast = useCallback(
    (itemId: string, delaySeconds = DEFAULT_UNDO_SEND_SECONDS) => {
      toast.success(`Sending in ${delaySeconds}s`, {
        duration: delaySeconds * 1000,
        action: {
          label: "Undo",
          onClick: () => cancelScheduled.mutate({ id: itemId }),
        },
      });
    },
    [cancelScheduled],
  );

  return {
    cancelScheduled,
    showUndoToast,
    undoSeconds: DEFAULT_UNDO_SEND_SECONDS,
  };
}
