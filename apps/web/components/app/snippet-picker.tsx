"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { FileText, Search } from "lucide-react";
import {
  renderSnippetTemplate,
  type SnippetVariables,
} from "@repo/services/snippets/template";
import { trpc } from "~/trpc/client";

type SnippetPickerProps = Readonly<{
  variables: SnippetVariables;
  onInsert: (renderedBody: string) => void;
  disabled?: boolean;
}>;

/**
 * Shared Snippet Picker for Compose and Reply boxes.
 * Opens via button click or Ctrl+; / Cmd+; shortcut and inserts safely interpolated templates.
 */
export function SnippetPicker({ variables, onInsert, disabled = false }: SnippetPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const snippetsQuery = trpc.snippets.list.useQuery({}, { staleTime: 60_000 });

  useEffect(() => {
    const onGlobalKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === ";" && !disabled) {
        event.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
  }, [disabled]);

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    const onMouseDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const filtered = useMemo(() => {
    const items = snippetsQuery.data?.snippets ?? [];
    const term = query.trim().toLowerCase();
    if (!term) return items;
    return items.filter(
      (s) =>
        s.shortcut.includes(term) ||
        s.title.toLowerCase().includes(term) ||
        s.body.toLowerCase().includes(term),
    );
  }, [snippetsQuery.data?.snippets, query]);

  const renderSnippetList = () => {
    if (snippetsQuery.isLoading) {
      return <p className="mailos-snippet-empty">Loading snippets…</p>;
    }
    if (filtered.length === 0) {
      return (
        <p className="mailos-snippet-empty">
          No snippets found.{" "}
          <Link href="/settings" onClick={() => setOpen(false)}>
            Create in Settings
          </Link>
        </p>
      );
    }
    return filtered.map((snippet) => {
      const rendered = renderSnippetTemplate(snippet.body, variables);
      return (
        <button
          key={snippet.id}
          type="button"
          role="menuitem"
          className="mailos-snippet-item"
          onClick={() => {
            onInsert(rendered);
            setQuery("");
            setOpen(false);
          }}
        >
          <div className="mailos-snippet-item-head">
            <span className="mailos-snippet-item-title">{snippet.title}</span>
            <code className="mailos-mono-tag">/{snippet.shortcut}</code>
          </div>
          <span className="mailos-snippet-item-preview">{rendered.slice(0, 90)}</span>
        </button>
      );
    });
  };

  return (
    <div ref={containerRef} className="mailos-popover-wrap">
      <button
        type="button"
        className="mailos-btn-ghost"
        disabled={disabled}
        title="Insert snippet (Ctrl+;)"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <FileText size={13} />
        Snippets
      </button>

      {open ? (
        <div className="mailos-snippet-popover" role="menu" aria-label="Insert snippet">
          <div className="mailos-snippet-search">
            <Search size={12} />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search /shortcut or title…"
              aria-label="Filter snippets"
            />
          </div>

          <div className="mailos-snippet-list">{renderSnippetList()}</div>
        </div>
      ) : null}
    </div>
  );
}
