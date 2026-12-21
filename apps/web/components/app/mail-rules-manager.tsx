"use client";

import { useState } from "react";
import { Loader2, Plus, Trash2, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "~/trpc/client";

const STARTER_RULES = [
  {
    label: "Stripe receipts → Finance",
    text: "When stripe sends an invoice, label Finance and archive",
  },
  {
    label: "Newsletters → read & archive",
    text: "If newsletter, mark read and archive",
  },
  {
    label: "Urgent subject → star",
    text: "Emails with subject urgent should be starred",
  },
] as const;

type RuleShape = {
  conditions: {
    fromIncludes?: string;
    subjectIncludes?: string;
    keyword?: string;
    hasUnsubscribe?: boolean;
    category?: string;
  };
  actions: {
    archive?: boolean;
    markRead?: boolean;
    star?: boolean;
    applyLabelName?: string;
    markCategory?: string;
  };
};

function getRulePills(rule: RuleShape): { conditions: string[]; actions: string[] } {
  const conditions: string[] = [];
  if (rule.conditions.fromIncludes) conditions.push(`from:${rule.conditions.fromIncludes}`);
  if (rule.conditions.subjectIncludes) conditions.push(`subject:${rule.conditions.subjectIncludes}`);
  if (rule.conditions.keyword) conditions.push(`keyword:${rule.conditions.keyword}`);
  if (rule.conditions.hasUnsubscribe) conditions.push("mailing-list");
  if (rule.conditions.category) conditions.push(`bundle:${rule.conditions.category}`);

  const actions: string[] = [];
  if (rule.actions.applyLabelName) actions.push(`label:${rule.actions.applyLabelName}`);
  if (rule.actions.markCategory) actions.push(`bundle→${rule.actions.markCategory}`);
  if (rule.actions.star) actions.push("star");
  if (rule.actions.markRead) actions.push("mark-read");
  if (rule.actions.archive) actions.push("archive");

  return { conditions, actions };
}

/** Settings panel for plain-English auto-triage mail rules. */
export function MailRulesManager() {
  const utils = trpc.useUtils();
  const listQuery = trpc.rules.list.useQuery({});
  const [plainText, setPlainText] = useState("");

  const createRule = trpc.rules.createFromText.useMutation({
    onSuccess: async () => {
      await utils.rules.list.invalidate();
      setPlainText("");
      toast.success("Rule created — applies automatically on incoming syncs");
    },
    onError: (e) => toast.error(e.message),
  });

  const toggleRule = trpc.rules.toggle.useMutation({
    onSuccess: async () => {
      await utils.rules.list.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });

  const deleteRule = trpc.rules.delete.useMutation({
    onSuccess: async () => {
      await utils.rules.list.invalidate();
      toast.success("Rule deleted");
    },
    onError: (e) => toast.error(e.message),
  });

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (plainText.trim().length < 5) return;
    createRule.mutate({ plainText: plainText.trim() });
  };

  const rules = listQuery.data?.rules ?? [];

  return (
    <section className="mailos-set-section">
      <div className="mailos-set-head">
        <div className="mailos-set-head-copy">
          <h2>Auto-Triage Rules</h2>
          <p>
            Write rules in plain English — MailOS runs them automatically whenever new mail syncs.
          </p>
        </div>
        <span className="mailos-rule-count">{rules.length} / 50</span>
      </div>

      <div className="mailos-set-row mailos-set-card-col">
        <form className="mailos-rule-form" onSubmit={handleSubmit}>
          <div className="mailos-rule-input-wrap">
            <Wand2 size={15} aria-hidden="true" style={{ flexShrink: 0 }} />
            <input
              type="text"
              className="mailos-set-input"
              aria-label="Describe a new mail triage rule"
              value={plainText}
              onChange={(e) => setPlainText(e.target.value)}
              placeholder="When stripe sends an invoice, label Finance and archive"
            />
          </div>
          <button
            type="submit"
            className="mailos-btn-accent"
            style={{ gap: 6, height: 42, flexShrink: 0 }}
            disabled={createRule.isPending || plainText.trim().length < 5}
          >
            {createRule.isPending ? (
              <Loader2 size={14} className="mailos-spin" aria-hidden="true" />
            ) : (
              <Plus size={14} aria-hidden="true" />
            )}
            {createRule.isPending ? "Creating…" : "Add rule"}
          </button>
        </form>

        <div className="mailos-rule-examples">
          <span className="mailos-rule-examples-label">Try</span>
          {STARTER_RULES.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="mailos-rule-example-chip"
              onClick={() => setPlainText(preset.text)}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {rules.length === 0 ? (
        <output className="mailos-empty-panel" style={{ display: "block" }}>
          <p style={{ margin: 0, fontSize: 13 }}>
            No auto-triage rules yet. Pick a starter chip above or describe your own rule.
          </p>
        </output>
      ) : (
        rules.map((rule) => {
          const pills = getRulePills(rule);
          return (
            <div
              key={rule.id}
              className="mailos-set-row mailos-rule-row"
              data-enabled={rule.enabled ? "true" : "false"}
            >
              <button
                type="button"
                role="switch"
                aria-checked={rule.enabled}
                aria-label={`Toggle rule ${rule.name}`}
                className="mailos-rule-switch"
                data-on={rule.enabled ? "true" : "false"}
                disabled={toggleRule.isPending}
                onClick={() => toggleRule.mutate({ id: rule.id, enabled: !rule.enabled })}
              />
              <div style={{ minWidth: 0, flex: 1 }}>
                <strong className="mailos-rule-title">{rule.plainText}</strong>
                <div className="mailos-rule-pills">
                  {pills.conditions.map((label) => (
                    <span key={`c-${label}`} className="mailos-rule-pill" data-kind="condition">
                      {label}
                    </span>
                  ))}
                  {pills.conditions.length > 0 && pills.actions.length > 0 ? (
                    <span className="mailos-rule-arrow" aria-hidden="true">→</span>
                  ) : null}
                  {pills.actions.map((label) => (
                    <span key={`a-${label}`} className="mailos-rule-pill" data-kind="action">
                      {label}
                    </span>
                  ))}
                </div>
              </div>
              <button
                type="button"
                className="mailos-app-iconbtn"
                title="Delete rule"
                aria-label={`Delete rule ${rule.name}`}
                disabled={deleteRule.isPending}
                onClick={() => deleteRule.mutate({ id: rule.id })}
              >
                <Trash2 size={13} />
              </button>
            </div>
          );
        })
      )}
    </section>
  );
}
