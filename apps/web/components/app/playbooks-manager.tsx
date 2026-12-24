"use client";

import { useState } from "react";
import { Loader2, Play, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "~/trpc/client";

/** Settings manager for multi-day HITL playbooks (always Queue-gated). */
export function PlaybooksManager() {
  const utils = trpc.useUtils();
  const listQuery = trpc.playbooks.list.useQuery({});
  const [name, setName] = useState("");
  const [waitDays, setWaitDays] = useState(3);
  const [actionKind, setActionKind] = useState<"queue_followup_draft" | "queue_calendar_block">(
    "queue_followup_draft",
  );

  const create = trpc.playbooks.create.useMutation({
    onSuccess: async () => {
      await utils.playbooks.list.invalidate();
      setName("");
      toast.success("Playbook created (actions always wait in Queue)");
    },
    onError: (e) => toast.error(e.message),
  });

  const toggle = trpc.playbooks.toggle.useMutation({
    onSuccess: async () => {
      await utils.playbooks.list.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });

  const remove = trpc.playbooks.delete.useMutation({
    onSuccess: async () => {
      await utils.playbooks.list.invalidate();
      toast.success("Playbook deleted");
    },
    onError: (e) => toast.error(e.message),
  });

  const runNow = trpc.playbooks.runNow.useMutation({
    onSuccess: async (res) => {
      await Promise.all([
        utils.playbooks.list.invalidate(),
        utils.queue.pendingCount.invalidate(),
        utils.queue.list.invalidate(),
      ]);
      toast.success(
        res.queuedCount === 0
          ? "No overdue threads matched this playbook."
          : `Queued ${res.queuedCount} follow-up item${res.queuedCount === 1 ? "" : "s"}.`,
      );
    },
    onError: (e) => toast.error(e.message),
  });

  const playbooks = listQuery.data?.playbooks ?? [];

  return (
    <section className="mailos-set-section">
      <div className="mailos-set-head">
        <div className="mailos-set-head-copy">
          <h2>Multi-Day Playbooks</h2>
          <p>
            Automatically stage follow-up drafts or calendar time-blocks in your{" "}
            <strong style={{ color: "var(--mailos-text)" }}>Queue</strong> after N days with no
            reply.
          </p>
        </div>
        <span className="mailos-rule-count">{playbooks.length} active</span>
      </div>

      <form
        className="mailos-set-row mailos-set-card-col"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim().length < 3) return;
          create.mutate({ name: name.trim(), waitDays, actionKind });
        }}
      >
        <div className="mailos-set-grid-2">
          <div>
            <label className="mailos-set-label" htmlFor="playbook-name">
              Playbook name
            </label>
            <input
              id="playbook-name"
              className="mailos-set-input"
              placeholder="e.g. Follow up quote after 3 days"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div>
            <label className="mailos-set-label" htmlFor="playbook-action">
              Action (via Queue)
            </label>
            <select
              id="playbook-action"
              className="mailos-set-input mailos-set-select"
              value={actionKind}
              onChange={(e) =>
                setActionKind(e.target.value as "queue_followup_draft" | "queue_calendar_block")
              }
            >
              <option value="queue_followup_draft">Queue follow-up draft</option>
              <option value="queue_calendar_block">Queue 30m calendar block</option>
            </select>
          </div>
        </div>

        <div className="mailos-set-footer">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <label className="mailos-set-label" htmlFor="playbook-days" style={{ margin: 0 }}>
              Wait days
            </label>
            <input
              id="playbook-days"
              type="number"
              min={1}
              max={30}
              className="mailos-set-input"
              style={{ width: 80, height: 36 }}
              value={waitDays}
              onChange={(e) => setWaitDays(Math.min(30, Math.max(1, Number(e.target.value) || 1)))}
            />
          </div>
          <button
            type="submit"
            className="mailos-btn-accent"
            style={{ gap: 6 }}
            disabled={create.isPending || name.trim().length < 3}
          >
            {create.isPending ? (
              <Loader2 size={13} className="mailos-spin" aria-hidden="true" />
            ) : (
              <Plus size={13} aria-hidden="true" />
            )}
            Add playbook
          </button>
        </div>
      </form>

      {playbooks.length === 0 ? (
        <output className="mailos-empty-panel" style={{ display: "block" }}>
          <p style={{ margin: 0, fontSize: 13 }}>No playbooks configured yet.</p>
        </output>
      ) : (
        playbooks.map((pb) => (
          <div
            key={pb.id}
            className="mailos-set-row mailos-rule-row"
            data-enabled={pb.enabled ? "true" : "false"}
          >
            <button
              type="button"
              role="switch"
              aria-checked={pb.enabled}
              aria-label={`Toggle playbook ${pb.name}`}
              className="mailos-rule-switch"
              data-on={pb.enabled ? "true" : "false"}
              disabled={toggle.isPending}
              onClick={() => toggle.mutate({ id: pb.id, enabled: !pb.enabled })}
            />
            <div style={{ minWidth: 0, flex: 1 }}>
              <strong className="mailos-rule-title">{pb.name}</strong>
              <div className="mailos-rule-pills">
                <span className="mailos-rule-pill" data-kind="condition">
                  no-reply:{pb.waitDays}d
                </span>
                <span className="mailos-rule-arrow" aria-hidden="true">→</span>
                <span className="mailos-rule-pill" data-kind="action">
                  {pb.actionKind === "queue_calendar_block" ? "queue-block-30m" : "queue-draft"}
                </span>
              </div>
            </div>
            <button
              type="button"
              className="mailos-btn-ghost mailos-risk-btn"
              disabled={runNow.isPending}
              title="Run this playbook now"
              onClick={() => runNow.mutate({ id: pb.id })}
            >
              <Play size={11} aria-hidden="true" />
              Run
            </button>
            <button
              type="button"
              className="mailos-app-iconbtn"
              aria-label={`Delete playbook ${pb.name}`}
              disabled={remove.isPending}
              onClick={() => remove.mutate({ id: pb.id })}
            >
              <Trash2 size={13} />
            </button>
          </div>
        ))
      )}
    </section>
  );
}
