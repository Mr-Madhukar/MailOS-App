"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { SNIPPET_VARIABLES } from "@repo/services/snippets/template";
import { trpc } from "~/trpc/client";

type FormState = {
  id?: string;
  shortcut: string;
  title: string;
  body: string;
};

const EMPTY_FORM: FormState = { shortcut: "", title: "", body: "" };

/** CRUD manager for reusable email snippets mounted inside Settings. */
export function SnippetsManager() {
  const utils = trpc.useUtils();
  const listQuery = trpc.snippets.list.useQuery({});
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [showForm, setShowForm] = useState(false);

  const upsert = trpc.snippets.upsert.useMutation({
    onSuccess: async () => {
      await utils.snippets.list.invalidate();
      setForm(EMPTY_FORM);
      setShowForm(false);
      toast.success("Snippet saved");
    },
    onError: (e) => toast.error(e.message),
  });

  const remove = trpc.snippets.delete.useMutation({
    onSuccess: async () => {
      await utils.snippets.list.invalidate();
      toast.success("Snippet deleted");
    },
    onError: (e) => toast.error(e.message),
  });

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    upsert.mutate({
      ...(form.id ? { id: form.id } : {}),
      shortcut: form.shortcut.trim().toLowerCase().replace(/^\/+/, ""),
      title: form.title.trim(),
      body: form.body,
    });
  };

  const snippets = listQuery.data?.snippets ?? [];

  return (
    <section className="mailos-set-section">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div>
          <h2>Snippets &amp; Templates</h2>
          <p>
            Insert reusable replies with <code>Ctrl+;</code> or <code>/shortcut</code> in Compose
            and Reply. Variables:{" "}
            {SNIPPET_VARIABLES.map((v) => (
              <code key={v} style={{ marginRight: 6 }}>{`{{${v}}}`}</code>
            ))}
          </p>
        </div>
        {!showForm ? (
          <button
            type="button"
            className="mailos-btn-accent"
            onClick={() => {
              setForm(EMPTY_FORM);
              setShowForm(true);
            }}
          >
            <Plus size={14} />
            New snippet
          </button>
        ) : null}
      </div>

      {showForm ? (
        <form className="mailos-set-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }} onSubmit={handleSubmit}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div>
              <label className="mailos-set-label" htmlFor="snippet-shortcut">
                Shortcut (lowercase)
              </label>
              <input
                id="snippet-shortcut"
                className="mailos-set-input"
                placeholder="e.g. intro"
                value={form.shortcut}
                onChange={(e) => setForm((f) => ({ ...f, shortcut: e.target.value }))}
                required
              />
            </div>
            <div>
              <label className="mailos-set-label" htmlFor="snippet-title">
                Title
              </label>
              <input
                id="snippet-title"
                className="mailos-set-input"
                placeholder="e.g. Intro follow-up"
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                required
              />
            </div>
          </div>
          <div>
            <label className="mailos-set-label" htmlFor="snippet-body">
              Body
            </label>
            <textarea
              id="snippet-body"
              className="mailos-set-input"
              rows={4}
              placeholder="Hi {{firstName}}, thanks for reaching out…"
              value={form.body}
              onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
              required
            />
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button
              type="button"
              className="mailos-btn-ghost"
              onClick={() => {
                setShowForm(false);
                setForm(EMPTY_FORM);
              }}
            >
              Cancel
            </button>
            <button type="submit" className="mailos-btn-accent" disabled={upsert.isPending}>
              {upsert.isPending ? "Saving…" : "Save snippet"}
            </button>
          </div>
        </form>
      ) : null}

      {snippets.length === 0 && !showForm ? (
        <div className="mailos-set-row">
          <span style={{ fontSize: 13, color: "var(--mailos-dim)" }}>
            No snippets yet. Create one to speed up recurring replies.
          </span>
        </div>
      ) : (
        snippets.map((snippet) => (
          <div key={snippet.id} className="mailos-set-row" style={{ gap: 12 }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <strong style={{ fontSize: 13.5 }}>{snippet.title}</strong>
                <code className="mailos-mono-tag">/{snippet.shortcut}</code>
              </div>
              <p style={{ fontSize: 12, color: "var(--mailos-dim)", marginTop: 4, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {snippet.body}
              </p>
            </div>
            <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
              <button
                type="button"
                className="mailos-app-iconbtn"
                title="Edit snippet"
                onClick={() => {
                  setForm({
                    id: snippet.id,
                    shortcut: snippet.shortcut,
                    title: snippet.title,
                    body: snippet.body,
                  });
                  setShowForm(true);
                }}
              >
                <Pencil size={13} />
              </button>
              <button
                type="button"
                className="mailos-app-iconbtn"
                title="Delete snippet"
                disabled={remove.isPending}
                onClick={() => remove.mutate({ id: snippet.id })}
              >
                <Trash2 size={13} />
              </button>
            </div>
          </div>
        ))
      )}
    </section>
  );
}
