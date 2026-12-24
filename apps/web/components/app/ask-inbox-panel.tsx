"use client";

import { useState } from "react";
import { Database, Loader2, Quote, RefreshCw, Search, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "~/trpc/client";

type AskInboxPanelProps = Readonly<{
  onSelectThread?: (threadId: string) => void;
}>;

/**
 * Cited "Ask my Inbox" Hybrid RAG panel (Neon pgvector + Postgres FTS + RRF).
 * Renders a compact toggle button that expands an inline Q&A panel with clickable citations.
 */
export function AskInboxPanel({ onSelectThread }: AskInboxPanelProps) {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");

  const ask = trpc.rag.askInbox.useMutation({
    onError: (e) => toast.error(e.message),
  });

  const sync = trpc.rag.syncIndex.useMutation({
    onSuccess: (res) => {
      toast.success(
        `Indexed ${res.indexedChunks} new chunk${res.indexedChunks === 1 ? "" : "s"} from ${res.threadsScanned} thread${res.threadsScanned === 1 ? "" : "s"}.`,
      );
    },
    onError: (e) => toast.error(e.message),
  });

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = question.trim();
    if (trimmed.length < 3 || ask.isPending) return;
    ask.mutate({ question: trimmed });
  };

  if (!open) {
    return (
      <div className="mailos-rag-toggle-row">
        <button
          type="button"
          className="mailos-bundle-chip mailos-rag-trigger"
          onClick={() => setOpen(true)}
        >
          <Sparkles size={11} aria-hidden="true" />
          <span>Ask my Inbox</span>
        </button>
      </div>
    );
  }

  const result = ask.data;

  const renderAskBody = () => {
    if (ask.isPending) {
      return (
        <output className="mailos-att-ai-loading">
          <Loader2 size={12} className="mailos-spin" aria-hidden="true" />
          Searching indexed threads &amp; drafting cited answer…
        </output>
      );
    }
    if (!result) return null;
    return (
      <div className="mailos-rag-result">
        <div className="mailos-rag-meta">
          <span className="mailos-rule-pill" data-kind={result.usedVectorSearch ? "action" : "condition"}>
            <Database size={10} style={{ marginRight: 4 }} aria-hidden="true" />
            {result.usedVectorSearch ? "pgvector + FTS" : "FTS only"}
          </span>
          <span className="mailos-mono-tag">
            {result.retrievedCount} chunk{result.retrievedCount === 1 ? "" : "s"}
          </span>
        </div>
        <p className="mailos-att-ai-answer">{result.answer}</p>
        {result.citations.length > 0 ? (
          <div className="mailos-rag-citations">
            {result.citations.map((cite, idx) => (
              <button
                key={`${cite.threadId}-${idx}`}
                type="button"
                className="mailos-rag-cite"
                onClick={() => onSelectThread?.(cite.threadId)}
              >
                <span className="mailos-rag-cite-head">
                  <Quote size={10} aria-hidden="true" />
                  <strong>{cite.subject}</strong>
                </span>
                <span className="mailos-rag-cite-claim">{cite.claim}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <section className="mailos-rag-panel" aria-label="Ask my Inbox semantic search">
      <div className="mailos-rag-head">
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Sparkles size={13} style={{ color: "var(--mailos-accent-bright)" }} aria-hidden="true" />
          <strong style={{ fontSize: 12.5 }}>Ask my Inbox</strong>
          <span className="mailos-mono-tag" style={{ fontSize: 10 }}>RAG</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <button
            type="button"
            className="mailos-btn-ghost mailos-risk-btn"
            disabled={sync.isPending}
            title="Index recent emails for semantic search"
            onClick={() => sync.mutate({ limit: 15 })}
          >
            {sync.isPending ? (
              <Loader2 size={11} className="mailos-spin" aria-hidden="true" />
            ) : (
              <RefreshCw size={11} aria-hidden="true" />
            )}
            <span>Index</span>
          </button>
          <button
            type="button"
            className="mailos-app-iconbtn"
            aria-label="Close Ask my Inbox"
            onClick={() => setOpen(false)}
          >
            <X size={13} />
          </button>
        </div>
      </div>

      <form className="mailos-att-ai-form" onSubmit={handleSubmit}>
        <input
          type="text"
          className="mailos-set-input mailos-att-ai-input"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="e.g. Which client asked about pricing or invoices?"
          aria-label="Ask a question across your email archive"
        />
        <button
          type="submit"
          className="mailos-btn-accent mailos-att-ai-submit"
          disabled={ask.isPending || question.trim().length < 3}
        >
          {ask.isPending ? (
            <Loader2 size={12} className="mailos-spin" aria-hidden="true" />
          ) : (
            <Search size={12} aria-hidden="true" />
          )}
          Ask
        </button>
      </form>

      {renderAskBody()}
    </section>
  );
}
