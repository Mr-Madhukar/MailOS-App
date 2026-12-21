"use client";

import { useState } from "react";
import { Archive, ExternalLink, Loader2, MailX } from "lucide-react";
import { toast } from "sonner";
import type { ThreadUnsubscribeInfo } from "@repo/services/inbox/unsubscribe";
import { trpc } from "~/trpc/client";

type UnsubscribeBannerProps = Readonly<{
  unsubscribe: ThreadUnsubscribeInfo;
  senderEmail?: string;
  canBulkArchive: boolean;
  onArchiveThread: () => void;
  onArchivedSender: () => void;
}>;

/**
 * Safe unsubscribe banner backed by RFC 2369 / RFC 8058 headers (with strict HTTPS fallback).
 * Includes confirmation state to prevent accidental clicks and optional "Archive all from sender".
 */
export function UnsubscribeBanner({
  unsubscribe,
  senderEmail,
  canBulkArchive,
  onArchiveThread,
  onArchivedSender,
}: UnsubscribeBannerProps) {
  const [confirming, setConfirming] = useState(false);

  const unsubscribeMutation = trpc.inbox.unsubscribeThread.useMutation({
    onSuccess: (res) => {
      setConfirming(false);
      if (res.mode === "one_click_post" && res.ok) {
        toast.success(res.message);
        return;
      }
      if (res.url) {
        window.open(res.url, "_blank", "noopener,noreferrer");
        toast.message(res.message);
      } else {
        toast.error(res.message);
      }
    },
    onError: (e) => {
      setConfirming(false);
      toast.error(e.message);
    },
  });

  const archiveSender = trpc.inbox.archiveBySender.useMutation({
    onSuccess: (res) => {
      let message = "No inbox threads left from this sender.";
      if (res.archivedThreads > 0) {
        const suffix = res.archivedThreads === 1 ? "" : "s";
        message = `Archived ${res.archivedThreads} thread${suffix} from sender`;
      }
      toast.success(message);
      onArchivedSender();
    },
    onError: (e) => toast.error(e.message),
  });

  const handleConfirmUnsubscribe = () => {
    if (unsubscribe.url) {
      unsubscribeMutation.mutate({
        url: unsubscribe.url,
        oneClickPost: unsubscribe.oneClickPost,
      });
      return;
    }
    if (unsubscribe.mailto) {
      window.open(`mailto:${encodeURIComponent(unsubscribe.mailto)}?subject=Unsubscribe`, "_blank", "noopener,noreferrer");
      setConfirming(false);
      toast.message("Opened mailto unsubscribe draft.");
    }
  };

  return (
    <div className="mailos-unsub-banner">
      <MailX size={13} />
      <span className="mailos-unsub-banner-label">
        {unsubscribe.oneClickPost ? "One-click unsubscribe available" : "Looks like a mailing list"}
      </span>

      {confirming ? (
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <button
            type="button"
            className="mailos-unsub-btn"
            disabled={unsubscribeMutation.isPending}
            onClick={handleConfirmUnsubscribe}
          >
            {unsubscribeMutation.isPending ? <Loader2 size={11} className="mailos-spin" /> : null}
            Confirm
          </button>
          <button
            type="button"
            className="mailos-unsub-archive"
            onClick={() => setConfirming(false)}
          >
            Cancel
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="mailos-unsub-btn"
          onClick={() => setConfirming(true)}
        >
          {unsubscribe.oneClickPost ? <MailX size={11} /> : <ExternalLink size={11} />}
          Unsubscribe
        </button>
      )}

      {canBulkArchive && senderEmail ? (
        <button
          type="button"
          className="mailos-unsub-archive"
          disabled={archiveSender.isPending}
          onClick={() => archiveSender.mutate({ senderEmail })}
        >
          <Archive size={11} />
          {archiveSender.isPending ? "Archiving…" : "Archive all from sender"}
        </button>
      ) : (
        <button
          type="button"
          className="mailos-unsub-archive"
          onClick={onArchiveThread}
        >
          <Archive size={11} />
          Archive
        </button>
      )}
    </div>
  );
}
