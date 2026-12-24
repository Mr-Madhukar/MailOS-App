"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Archive,
  Calendar,
  CheckCircle2,
  Clock3,
  Mail,
  Search,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from "lucide-react";

import { trpc } from "~/trpc/client";
import { OutboundRiskBadges } from "~/components/app/outbound-risk-badges";
import type { RouterOutputs } from "@repo/trpc/client";
import { SkeletonList } from "~/components/app/skeleton-list";
import { QueryErrorState } from "~/components/app/query-error-state";
import { dismissBriefThreadFromQueueItem } from "~/lib/brief-dismissals";
import { useQueueIntegrationGate } from "~/components/app/connect-required-modal";
import {
  isoToLocalDateTimeInput,
  localDateTimeRangeToPayload,
  validateLocalDateTimeRange,
} from "~/lib/calendar-datetime";
import { useModalBackdrop } from "~/hooks/use-modal-backdrop";
import { TimePresetPopover } from "~/components/app/time-preset-popover";
import { useUndoSend } from "~/hooks/use-undo-send";
import { formatScheduledLabel } from "@repo/services/time/presets";

const KIND_LABEL: Record<string, string> = {
  email_send: "Send email",
  email_draft: "Save draft",
  draft_send: "Send draft",
  calendar_invite: "Calendar invite",
  meeting_bundle: "Meeting + email",
  calendar_archive: "Reschedule event",
  calendar_delete: "Delete event",
  calendar_update: "Update event details",
};

type ArchiveConfirmState = {
  itemId: string;
  title: string;
  startAt: string;
  endAt: string;
};

function kindIcon(kind: string) {
  if (kind === "calendar_delete") return Trash2;
  if (kind === "calendar_update") return Sparkles;
  if (kind === "calendar_archive") return Archive;
  if (kind.includes("calendar") || kind === "meeting_bundle") return Calendar;
  return Mail;
}

function kindLabel(kind: string, payload: Record<string, unknown>) {
  if (kind === "calendar_delete" && payload.cancelWithNotify === true) return "Cancel event";
  return KIND_LABEL[kind] ?? kind;
}

function readArchivePayload(payload: Record<string, unknown>) {
  const startRaw = payload.startDateTime;
  const endRaw = payload.endDateTime;
  const tzRaw = payload.timeZone;
  return {
    startDateTime: typeof startRaw === "string" ? startRaw : "",
    endDateTime: typeof endRaw === "string" ? endRaw : "",
    timeZone: typeof tzRaw === "string" ? tzRaw : undefined,
  };
}

type QueueListItem = RouterOutputs["queue"]["list"]["items"][number];

type ActiveQueueAction = "approve" | "dismiss" | null;

function getDismissButtonLabel(
  isItemActive: boolean,
  activeAction: ActiveQueueAction,
  isProcessing: boolean,
): string {
  if (isItemActive && activeAction === "dismiss") {
    return "Removing…";
  }
  if (isProcessing) {
    return "Cancel";
  }
  return "Dismiss";
}

function getApproveButtonLabel(
  isProcessing: boolean,
  canRetry: boolean,
  defaultLabel: string,
): string {
  if (isProcessing) {
    return "Processing…";
  }
  if (canRetry) {
    return "Retry";
  }
  return defaultLabel;
}

function formatRecipientValue(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (Array.isArray(value)) {
    const list = value.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
    return list.length > 0 ? list.join(", ") : null;
  }
  return null;
}

interface QueueCardProps {
  readonly item: QueueListItem;
  readonly anyBusy: boolean;
  readonly activeItemId: string | null;
  readonly activeAction: ActiveQueueAction;
  readonly approveLabel: (item: QueueListItem) => string;
  readonly onDismiss: (id: string) => void;
  readonly onApprove: (item: QueueListItem) => void;
  readonly onSchedule: (id: string, date: Date) => void;
  readonly onCancelScheduled: (id: string) => void;
}

function QueueStatusBadge({
  status,
  scheduledAt,
}: Readonly<{
  status: QueueListItem["status"];
  scheduledAt: QueueListItem["scheduledAt"];
}>) {
  const isScheduled = status === "scheduled";
  const label = isScheduled && scheduledAt ? `scheduled · ${formatScheduledLabel(scheduledAt)}` : status;

  return (
    <span className="mailos-queue-status" data-status={status}>
      {status === "approved" && <CheckCircle2 size={13} />}
      {isScheduled && <Clock3 size={13} />}
      {(status === "dismissed" || status === "failed") && <XCircle size={13} />}
      {label}
    </span>
  );
}

function QueueCardActions({
  item,
  anyBusy,
  isScheduled,
  isProcessing,
  canRetry,
  canSchedule,
  isItemActive,
  activeAction,
  approveLabel,
  onDismiss,
  onApprove,
  onSchedule,
  onCancelScheduled,
}: Readonly<{
  item: QueueListItem;
  anyBusy: boolean;
  isScheduled: boolean;
  isProcessing: boolean;
  canRetry: boolean;
  canSchedule: boolean;
  isItemActive: boolean;
  activeAction: ActiveQueueAction;
  approveLabel: (item: QueueListItem) => string;
  onDismiss: (id: string) => void;
  onApprove: (item: QueueListItem) => void;
  onSchedule: (id: string, date: Date) => void;
  onCancelScheduled: (id: string) => void;
}>) {
  const primaryLabel = isScheduled
    ? "Send now"
    : getApproveButtonLabel(isProcessing, canRetry, approveLabel(item));

  return (
    <div className="mailos-queue-card-actions">
      {isScheduled ? (
        <button
          type="button"
          className="mailos-btn-ghost"
          disabled={anyBusy}
          onClick={() => onCancelScheduled(item.id)}
        >
          Undo / Edit
        </button>
      ) : (
        <button
          type="button"
          className="mailos-btn-ghost"
          disabled={anyBusy}
          onClick={() => onDismiss(item.id)}
        >
          {getDismissButtonLabel(isItemActive, activeAction, isProcessing)}
        </button>
      )}
      {canSchedule ? (
        <TimePresetPopover
          label="Send later"
          triggerLabel="Schedule"
          disabled={anyBusy}
          onPickDate={(date) => onSchedule(item.id, date)}
        />
      ) : null}
      <button
        type="button"
        className="mailos-btn-accent"
        disabled={anyBusy || isProcessing}
        onClick={() => onApprove(item)}
      >
        {primaryLabel}
      </button>
    </div>
  );
}

function QueueOutboundRisk({ item }: Readonly<{ item: QueueListItem }>) {
  const isEmail = item.kind === "email_send" || item.kind === "email_draft";
  if (!isEmail) return null;

  const to = typeof item.payload?.to === "string" ? item.payload.to : undefined;
  const subject = typeof item.payload?.subject === "string" ? item.payload.subject : item.title;
  const body = typeof item.payload?.body === "string" ? item.payload.body : item.preview ?? "";
  const attachmentCount = Array.isArray(item.payload?.attachments)
    ? item.payload.attachments.length
    : 0;

  return (
    <OutboundRiskBadges
      to={to}
      subject={subject}
      body={body}
      attachmentCount={attachmentCount}
      allowAiCheck
    />
  );
}

function QueueCard({
  item,
  anyBusy,
  activeItemId,
  activeAction,
  approveLabel,
  onDismiss,
  onApprove,
  onSchedule,
  onCancelScheduled,
}: Readonly<QueueCardProps>) {
  const Icon = kindIcon(item.kind);
  const isScheduled = item.status === "scheduled";
  const isPending = item.status === "pending" || item.status === "processing" || isScheduled;
  const isProcessing = item.status === "processing";
  const canRetry = item.status === "failed";
  const canSchedule = item.status === "pending" || item.status === "failed";
  const showActions = isPending || canRetry;
  const isItemActive = activeItemId === item.id;
  const ccRecipient = formatRecipientValue(item.payload?.cc);
  const bccRecipient = formatRecipientValue(item.payload?.bcc);
  const hasRecipients =
    (item.kind === "email_send" || item.kind === "email_draft") &&
    Boolean(ccRecipient || bccRecipient);

  return (
    <article key={item.id} className="mailos-queue-card" data-status={item.status}>
      <div className="mailos-queue-card-head">
        <span className="mailos-queue-card-icon">
          <Icon size={16} />
        </span>
        <div className="mailos-queue-card-meta">
          <h3>{item.title}</h3>
          <div className="mailos-queue-card-tags">
            <span className="mailos-mono-tag">{kindLabel(item.kind, item.payload)}</span>
            <span className="mailos-queue-card-time">
              <Clock3 size={12} />
              {new Date(item.createdAt).toLocaleString()}
            </span>
          </div>
        </div>
        {!isPending || isScheduled ? (
          <QueueStatusBadge status={item.status} scheduledAt={item.scheduledAt} />
        ) : null}
      </div>

      {item.preview ? <p className="mailos-queue-card-preview">{item.preview}</p> : null}
      {hasRecipients ? (
        <div
          className="mailos-queue-card-recipients"
          style={{ display: "flex", gap: 12, fontSize: 12, color: "var(--muted)", marginTop: 4 }}
        >
          {ccRecipient ? (
            <span>
              <strong>Cc:</strong> {ccRecipient}
            </span>
          ) : null}
          {bccRecipient ? (
            <span>
              <strong>Bcc:</strong> {bccRecipient}
            </span>
          ) : null}
        </div>
      ) : null}
      {item.errorMessage ? (
        <p className="mailos-queue-card-error">{item.errorMessage}</p>
      ) : null}

      {showActions ? <QueueOutboundRisk item={item} /> : null}

      {showActions ? (
        <QueueCardActions
          item={item}
          anyBusy={anyBusy}
          isScheduled={isScheduled}
          isProcessing={isProcessing}
          canRetry={canRetry}
          canSchedule={canSchedule}
          isItemActive={isItemActive}
          activeAction={activeAction}
          approveLabel={approveLabel}
          onDismiss={onDismiss}
          onApprove={onApprove}
          onSchedule={onSchedule}
          onCancelScheduled={onCancelScheduled}
        />
      ) : null}
    </article>
  );
}

function applyOptimisticQueueStatus(
  old: RouterOutputs["queue"]["list"] | undefined,
  tab: "pending" | "all",
  id: string,
  newStatus: "approved" | "dismissed",
) {
  if (!old) return old;
  if (tab === "pending") {
    return {
      ...old,
      items: old.items.filter((item) => item.id !== id),
    };
  }
  return {
    ...old,
    items: old.items.map((item) =>
      item.id === id ? { ...item, status: newStatus } : item,
    ),
  };
}

export default function QueuePage() {
  const [tab, setTab] = useState<"pending" | "all">("pending");
  const [archiveConfirm, setArchiveConfirm] = useState<ArchiveConfirmState | null>(null);
  const [activeItemId, setActiveItemId] = useState<string | null>(null);
  const [activeAction, setActiveAction] = useState<ActiveQueueAction>(null);
  const [search, setSearch] = useState("");
  const utils = trpc.useUtils();
  const meQuery = trpc.auth.me.useQuery({});
  const { checkBeforeApprove, showRequirementFromError, modal: connectModal } =
    useQueueIntegrationGate(meQuery.data?.email);
  const { cancelScheduled, showUndoToast, undoSeconds } = useUndoSend();

  const scheduleItem = trpc.queue.schedule.useMutation({
    onSuccess: async (data) => {
      await Promise.all([
        utils.queue.list.invalidate(),
        utils.queue.pendingCount.invalidate(),
      ]);
      toast.success(`Scheduled for ${formatScheduledLabel(data.scheduledAt)}`);
    },
    onError: (e) => toast.error(e.message),
  });

  const itemsQuery = trpc.queue.list.useQuery({ status: tab === "pending" ? "pending" : "all" });

  const approve = trpc.queue.approve.useMutation({
    onMutate: async ({ id }) => {
      setActiveItemId(id);
      setActiveAction("approve");
      // Optimistic update: mark item as approved immediately
      await utils.queue.list.cancel();
      const prev = utils.queue.list.getData({ status: tab === "pending" ? "pending" : "all" });
      utils.queue.list.setData({ status: tab === "pending" ? "pending" : "all" }, (old) =>
        applyOptimisticQueueStatus(old, tab, id, "approved"),
      );
      return { prev };
    },
    onSuccess: async (data) => {
      dismissBriefThreadFromQueueItem(data);
      await utils.queue.list.invalidate();
      await utils.queue.pendingCount.invalidate();
      await utils.inbox.listThreads.invalidate();
      await utils.calendar.listEvents.invalidate();
      await utils.calendar.listEvents.refetch();
      await utils.ai.dailyBrief.invalidate();
      setArchiveConfirm(null);

      if (data.status === "scheduled") {
        showUndoToast(data.id, undoSeconds);
        return;
      }

      if (data.kind === "calendar_archive") {
        toast.success("Approved — event rescheduled on your calendar");
      } else if (data.kind === "calendar_delete") {
        toast.success("Approved — event deleted from Google Calendar");
      } else if (data.kind === "meeting_bundle" || data.kind === "calendar_invite") {
        toast.success("Approved — calendar invite sent");
      } else if (data.kind === "email_draft") {
        toast.success("Draft saved to Gmail");
      } else {
        toast.success("Approved and sent");
      }
    },
    onError: (error, _vars, ctx) => {
      handleQueueMutationError(error, ctx);
    },
    onSettled: () => {
      setActiveItemId(null);
      setActiveAction(null);
    },
  });

  const dismiss = trpc.queue.dismiss.useMutation({
    onMutate: async ({ id }) => {
      setActiveItemId(id);
      setActiveAction("dismiss");
      await utils.queue.list.cancel();
      const prev = utils.queue.list.getData({ status: tab === "pending" ? "pending" : "all" });
      const dismissedItem = prev?.items.find((item) => item.id === id);
      utils.queue.list.setData({ status: tab === "pending" ? "pending" : "all" }, (old) =>
        applyOptimisticQueueStatus(old, tab, id, "dismissed"),
      );
      return { prev, dismissedItem };
    },
    onSuccess: async (_data, _vars, ctx) => {
      await utils.queue.list.invalidate();
      await utils.queue.pendingCount.invalidate();
      if (ctx?.dismissedItem?.kind === "calendar_delete") {
        toast.success("Delete request cancelled — event stays on your calendar");
      } else {
        toast.success("Removed from queue");
      }
    },
    onError: (error, _vars, ctx) => {
      handleQueueMutationError(error, ctx);
    },
    onSettled: () => {
      setActiveItemId(null);
      setActiveAction(null);
    },
  });

  const items = useMemo(() => itemsQuery.data?.items ?? [], [itemsQuery.data?.items]);
  const pending = items.filter(
    (item) => item.status === "pending" || item.status === "scheduled" || item.status === "processing",
  );
  const anyBusy =
    activeItemId !== null || approve.isPending || dismiss.isPending || scheduleItem.isPending || cancelScheduled.isPending;
  const archiveDialogRef = useModalBackdrop(
    Boolean(archiveConfirm),
    () => setArchiveConfirm(null),
    anyBusy,
  );

  const handleQueueMutationError = (
    error: { message: string },
    ctx?: { prev: typeof itemsQuery.data },
  ) => {
    const alreadyResolved = /already resolved|not found/i.test(error.message);
    if (alreadyResolved) {
      void utils.queue.list.invalidate();
      void utils.queue.pendingCount.invalidate();
      toast.message("That item was already processed — refreshing queue.");
      return;
    }

    if (showRequirementFromError(error.message)) {
      void utils.queue.list.invalidate();
      void utils.queue.pendingCount.invalidate();
      return;
    }

    if (/PRECONDITION_FAILED|Could not complete|not connected/i.test(error.message)) {
      void utils.queue.list.invalidate();
      void utils.queue.pendingCount.invalidate();
      toast.error(
        error.message.includes("Check your connections")
          ? `${error.message} The item is still in your queue — fix the issue and try again.`
          : error.message,
      );
      return;
    }

    toast.error(error.message);
    if (ctx?.prev) {
      utils.queue.list.setData({ status: tab === "pending" ? "pending" : "all" }, ctx.prev);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        (item.preview ?? "").toLowerCase().includes(q) ||
        kindLabel(item.kind, item.payload).toLowerCase().includes(q),
    );
  }, [items, search]);

  const approveLabel = (item: (typeof items)[number]) => {
    if (activeItemId === item.id && activeAction === "approve") {
      if (item.kind === "calendar_archive") return "Proceeding…";
      if (item.kind === "email_draft") return "Saving…";
      if (item.kind === "draft_send") return "Sending…";
      return "Sending…";
    }
    if (item.kind === "calendar_archive") return "Review dates";
    if (item.kind === "calendar_delete") {
      return item.payload.cancelWithNotify === true ? "Approve cancel" : "Approve delete";
    }
    if (item.kind === "draft_send") return "Approve & send draft";
    return "Approve & send";
  };

  const handleApproveClick = (item: (typeof items)[number]) => {
    if (!checkBeforeApprove(item.kind)) return;
    if (item.kind === "calendar_archive") {
      const archive = readArchivePayload(item.payload);
      setArchiveConfirm({
        itemId: item.id,
        title: item.title,
        startAt: isoToLocalDateTimeInput(archive.startDateTime),
        endAt: isoToLocalDateTimeInput(archive.endDateTime),
      });
      return;
    }
    const supportsUndo =
      (item.kind === "email_send" || item.kind === "draft_send") && item.status !== "scheduled";
    approve.mutate({
      id: item.id,
      ...(supportsUndo ? { delaySeconds: undoSeconds } : {}),
    });
  };

  // Keyboard shortcut: press A to approve first pending item, D to dismiss it.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      if (event.key === "a" || event.key === "A") {
        const first = pending[0];
        if (first && !anyBusy) handleApproveClick(first);
      } else if (event.key === "d" || event.key === "D") {
        const first = pending[0];
        if (first && !anyBusy) dismiss.mutate({ id: first.id });
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, anyBusy]);

  const archiveDateError = useMemo(() => {
    if (!archiveConfirm) return null;
    const check = validateLocalDateTimeRange(archiveConfirm.startAt, archiveConfirm.endAt);
    return check.valid ? null : check.message;
  }, [archiveConfirm]);

  const renderQueueContent = () => {
    if (itemsQuery.isLoading) {
      return <SkeletonList count={6} />;
    }
    if (itemsQuery.isError) {
      return (
        <QueryErrorState
          title="Couldn't load queue"
          message={itemsQuery.error.message}
          onRetry={() => void itemsQuery.refetch()}
          className="mailos-app-empty"
          style={{ marginTop: 24 }}
        />
      );
    }
    if (tab === "pending" && pending.length === 0) {
      return (
        <div className="mailos-app-empty" style={{ marginTop: 24 }}>
          <div className="mailos-app-empty-icon">
            <Sparkles size={24} />
          </div>
          <div>
            <h3>Nothing waiting for approval</h3>
            <p>Queue a reply or meeting from Inbox — it will show up here before anything sends.</p>
          </div>
          <Link
            href="/inbox"
            className="mailos-btn-accent"
            style={{ fontSize: 13, padding: "10px 18px" }}
          >
            Open inbox
          </Link>
        </div>
      );
    }
    return (
      <div className="mailos-queue-list">
        {filtered.map((item) => (
          <QueueCard
            key={item.id}
            item={item}
            anyBusy={anyBusy}
            activeItemId={activeItemId}
            activeAction={activeAction}
            approveLabel={approveLabel}
            onDismiss={(id) => dismiss.mutate({ id })}
            onApprove={handleApproveClick}
            onSchedule={(id, date) => scheduleItem.mutate({ id, scheduledAt: date.toISOString() })}
            onCancelScheduled={(id) => cancelScheduled.mutate({ id })}
          />
        ))}
      </div>
    );
  };

  return (
    <div className="mailos-queue-page">
      <div className="mailos-queue-hero">
        <div>
          <h2>Approval queue</h2>
          <p>
            Replies, drafts, and calendar actions wait here. Nothing sends until you approve — human
            in the loop, powered by Corsair.
          </p>
        </div>
        <Link
          href="/inbox"
          className="mailos-btn-ghost"
          style={{ fontSize: 13, padding: "8px 14px" }}
        >
          Back to inbox
        </Link>
      </div>

      <div className="mailos-queue-tabs">
        <button
          type="button"
          className="mailos-inbox-tab"
          data-active={tab === "pending"}
          onClick={() => setTab("pending")}
        >
          Pending
        </button>
        <button
          type="button"
          className="mailos-inbox-tab"
          data-active={tab === "all"}
          onClick={() => setTab("all")}
        >
          History
        </button>
      </div>

      <div className="mailos-queue-search">
        <Search size={14} className="mailos-queue-search-icon" />
        <input
          className="mailos-set-input"
          placeholder="Filter by title, preview, or type…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ paddingLeft: 30, fontSize: 13 }}
        />
      </div>

      {renderQueueContent()}

      {archiveConfirm ? (
        <dialog
          ref={archiveDialogRef}
          open
          aria-modal="true"
          className="mailos-modal-backdrop mailos-modal-backdrop--confirm"
        >
          <div className="mailos-modal mailos-cal-delete-modal mailos-cal-confirm-modal">
            <div className="mailos-modal-head">
              <h3>Confirm dates</h3>
              <button
                type="button"
                className="mailos-app-iconbtn"
                disabled={anyBusy}
                onClick={() => setArchiveConfirm(null)}
              >
                <X size={14} />
              </button>
            </div>
            <div className="mailos-cal-event-detail">
              <p className="mailos-cal-confirm-title">{archiveConfirm.title}</p>
              <p className="mailos-cal-event-detail-copy">
                Confirm or edit the dates below, then proceed. The event stays as a normal calendar
                entry — this step only approves your queued request.
              </p>
              <div className="mailos-modal-row">
                <div>
                  <label className="mailos-set-label" htmlFor="archive-start">
                    Starts
                  </label>
                  <input
                    id="archive-start"
                    className="mailos-set-input"
                    type="datetime-local"
                    value={archiveConfirm.startAt}
                    onChange={(event) =>
                      setArchiveConfirm((current) =>
                        current ? { ...current, startAt: event.target.value } : current,
                      )
                    }
                  />
                </div>
                <div>
                  <label className="mailos-set-label" htmlFor="archive-end">
                    Ends
                  </label>
                  <input
                    id="archive-end"
                    className="mailos-set-input"
                    type="datetime-local"
                    value={archiveConfirm.endAt}
                    onChange={(event) =>
                      setArchiveConfirm((current) =>
                        current ? { ...current, endAt: event.target.value } : current,
                      )
                    }
                  />
                </div>
              </div>
              {archiveDateError ? (
                <p className="mailos-cal-date-error">{archiveDateError}</p>
              ) : null}
            </div>
            <div className="mailos-modal-actions">
              <button
                type="button"
                className="mailos-btn-ghost"
                disabled={anyBusy}
                onClick={() => setArchiveConfirm(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="mailos-btn-accent"
                disabled={anyBusy || Boolean(archiveDateError)}
                onClick={() => {
                  if (archiveDateError) {
                    toast.error(archiveDateError);
                    return;
                  }
                  if (!checkBeforeApprove("calendar_archive")) return;
                  try {
                    const archive = localDateTimeRangeToPayload(
                      archiveConfirm.startAt,
                      archiveConfirm.endAt,
                    );
                    approve.mutate({
                      id: archiveConfirm.itemId,
                      archive,
                    });
                  } catch (error) {
                    toast.error(error instanceof Error ? error.message : "Please review your dates");
                  }
                }}
              >
                {activeItemId === archiveConfirm.itemId && activeAction === "approve"
                  ? "Proceeding…"
                  : "Proceed"}
              </button>
            </div>
          </div>
        </dialog>
      ) : null}

      {connectModal}
    </div>
  );
}
