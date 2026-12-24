"use client";

import { CalendarClock, Check, Loader2, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import { TimeBlockButton } from "~/components/app/time-block-button";
import { trpc } from "~/trpc/client";

type CommitmentsPanelProps = Readonly<{
  limit?: number;
  title?: string;
  compact?: boolean;
}>;

/**
 * Shared Commitment & Deadline Radar panel reused in Brief and Calendar.
 * Reuses Tier 2 `TimeBlockButton` so any promise can be blocked on Calendar via Queue.
 */
export function CommitmentsPanel({
  limit = 12,
  title = "Commitments & Deadlines",
  compact = false,
}: CommitmentsPanelProps) {
  const utils = trpc.useUtils();
  const listQuery = trpc.commitments.list.useQuery(
    { status: "open", limit },
    { staleTime: 60_000 },
  );

  const updateStatus = trpc.commitments.updateStatus.useMutation({
    onSuccess: async () => {
      await utils.commitments.list.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });

  const scan = trpc.commitments.scanRecent.useMutation({
    onSuccess: async (res) => {
      await utils.commitments.list.invalidate();
      toast.success(
        `Scanned ${res.scanned} email${res.scanned === 1 ? "" : "s"} — found ${res.extracted} commitment${res.extracted === 1 ? "" : "s"}.`,
      );
    },
    onError: (e) => toast.error(e.message),
  });

  const items = listQuery.data?.items ?? [];

  return (
    <section className="mailos-set-section mailos-followup-strip">
      <div className="mailos-set-head">
        <div className="mailos-set-head-copy">
          <h2>{title}</h2>
          <p>
            Promises and due dates extracted from your emails — block focus time or mark done.
          </p>
        </div>
        <button
          type="button"
          className="mailos-btn-ghost mailos-risk-btn"
          disabled={scan.isPending}
          onClick={() => scan.mutate({ limit: 10 })}
        >
          {scan.isPending ? (
            <Loader2 size={11} className="mailos-spin" aria-hidden="true" />
          ) : (
            <RefreshCw size={11} aria-hidden="true" />
          )}
          <span>{scan.isPending ? "Scanning…" : "Scan emails"}</span>
        </button>
      </div>

      {items.length === 0 ? (
        <output className="mailos-empty-panel" style={{ display: "block" }}>
          <p style={{ margin: 0, fontSize: 12.5 }}>
            No open commitments yet. Click <strong>Scan emails</strong> to extract promises &amp;
            deadlines from recent mail.
          </p>
        </output>
      ) : (
        items.map((item) => {
          const isOwedByMe = item.direction === "owed_by_me";
          const dueLabel = item.dueDate
            ? new Date(item.dueDate).toLocaleDateString(undefined, {
                month: "short",
                day: "numeric",
              })
            : null;
          return (
            <div key={item.id} className="mailos-set-row mailos-followup-row">
              <div className="mailos-set-row-meta">
                <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6, marginBottom: 4 }}>
                  <span
                    className="mailos-rule-pill"
                    data-kind={isOwedByMe ? "condition" : "action"}
                  >
                    {isOwedByMe ? "Owed by me" : "Owed to me"}
                  </span>
                  {dueLabel ? (
                    <span className="mailos-followup-urgency" data-urgent={isOwedByMe ? "true" : "false"}>
                      <CalendarClock size={10} style={{ marginRight: 3, verticalAlign: "middle" }} aria-hidden="true" />
                      Due {dueLabel}
                    </span>
                  ) : null}
                </div>
                <h4>{item.summary}</h4>
                <p>{item.counterparty}</p>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0, flexWrap: "wrap" }}>
                {!compact ? (
                  <TimeBlockButton
                    title={item.summary}
                    notes={`Counterparty: ${item.counterparty}`}
                    triggerLabel="Block 30m"
                  />
                ) : null}
                <button
                  type="button"
                  className="mailos-app-iconbtn"
                  title="Mark done"
                  aria-label={`Mark commitment done: ${item.summary}`}
                  disabled={updateStatus.isPending}
                  onClick={() => updateStatus.mutate({ id: item.id, status: "done" })}
                >
                  <Check size={13} />
                </button>
                <button
                  type="button"
                  className="mailos-app-iconbtn"
                  title="Dismiss"
                  aria-label={`Dismiss commitment: ${item.summary}`}
                  disabled={updateStatus.isPending}
                  onClick={() => updateStatus.mutate({ id: item.id, status: "dismissed" })}
                >
                  <X size={13} />
                </button>
              </div>
            </div>
          );
        })
      )}
    </section>
  );
}
