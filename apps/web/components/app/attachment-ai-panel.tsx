"use client";

import { useState } from "react";
import { FileText, Loader2, RotateCcw, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "~/trpc/client";

type AttachmentAiButtonProps = Readonly<{
  messageId: string;
  attachmentId: string;
  filename: string;
  mimeType: string;
}>;

const SUPPORTED_EXT_RE = /\.(pdf|png|jpe?g|webp|txt|csv|md|json|log)$/i;

const QUICK_PROMPTS = [
  "Summarize key details",
  "Due date & total?",
  "Any action items?",
] as const;

export function isUiReadableAttachment(filename: string, mimeType: string): boolean {
  const mime = mimeType.toLowerCase();
  return (
    mime === "application/pdf" ||
    mime === "image/png" ||
    mime === "image/jpeg" ||
    mime === "image/webp" ||
    mime.startsWith("text/plain") ||
    mime.startsWith("text/csv") ||
    mime.startsWith("text/markdown") ||
    mime.startsWith("application/json") ||
    SUPPORTED_EXT_RE.test(filename)
  );
}

function AttachmentAiResult({
  isPending,
  filename,
  error,
  answer,
  onRetry,
}: Readonly<{
  isPending: boolean;
  filename: string;
  error: string | null;
  answer: string | null;
  onRetry: () => void;
}>) {
  if (isPending) {
    return (
      <output className="mailos-att-ai-loading">
        <Loader2 size={12} className="mailos-spin" aria-hidden="true" />
        Extracting and analyzing {filename}…
      </output>
    );
  }
  if (error) {
    return (
      <div className="mailos-att-ai-error" role="alert">
        <span>{error}</span>
        <button type="button" className="mailos-btn-ghost mailos-att-ai-trigger" onClick={onRetry}>
          <RotateCcw size={11} aria-hidden="true" />
          Retry
        </button>
      </div>
    );
  }
  if (!answer) {
    return null;
  }
  return <p className="mailos-att-ai-answer">{answer}</p>;
}

/** Inline AI reader button & answer panel for email attachments (PDF/TXT/CSV/MD/JSON). */
export function AttachmentAiButton({
  messageId,
  attachmentId,
  filename,
  mimeType,
}: AttachmentAiButtonProps) {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);

  const analyze = trpc.ai.analyzeAttachment.useMutation({
    onMutate: () => {
      setLastError(null);
    },
    onSuccess: (res) => {
      setAnswer(res.answer);
      setTruncated(res.truncated);
    },
    onError: (e) => {
      setLastError(e.message);
      toast.error(e.message);
    },
  });

  if (!isUiReadableAttachment(filename, mimeType)) return null;

  const runAnalysis = (promptOverride?: string) => {
    const q = (promptOverride ?? question).trim();
    if (promptOverride !== undefined) setQuestion(promptOverride);
    analyze.mutate({
      messageId,
      attachmentId,
      filename,
      mimeType,
      ...(q ? { question: q } : {}),
    });
  };

  return (
    <div className="mailos-att-ai-wrap" data-open={open ? "true" : "false"}>
      <button
        type="button"
        className="mailos-btn-ghost mailos-att-ai-trigger"
        data-active={open ? "true" : "false"}
        aria-expanded={open}
        onClick={() => {
          const nextOpen = !open;
          setOpen(nextOpen);
          if (nextOpen && !answer && !analyze.isPending) {
            runAnalysis();
          }
        }}
      >
        {analyze.isPending ? (
          <Loader2 size={11} className="mailos-spin" aria-hidden="true" />
        ) : (
          <Sparkles size={11} aria-hidden="true" />
        )}
        Ask AI
      </button>

      {open ? (
        <div className="mailos-att-ai-panel">
          <div className="mailos-att-ai-head">
            <div className="mailos-att-ai-file" title={filename}>
              <FileText size={12} aria-hidden="true" />
              <span>{filename}</span>
              {truncated ? <span className="mailos-att-ai-badge">Excerpt</span> : null}
            </div>
            <button
              type="button"
              className="mailos-app-iconbtn"
              aria-label="Close AI attachment panel"
              onClick={() => setOpen(false)}
            >
              <X size={12} />
            </button>
          </div>

          <div className="mailos-att-ai-chips">
            {QUICK_PROMPTS.map((chip) => (
              <button
                key={chip}
                type="button"
                className="mailos-att-ai-chip"
                disabled={analyze.isPending}
                onClick={() => runAnalysis(chip)}
              >
                {chip}
              </button>
            ))}
          </div>

          <form
            className="mailos-att-ai-form"
            onSubmit={(e) => {
              e.preventDefault();
              runAnalysis();
            }}
          >
            <input
              type="text"
              className="mailos-set-input mailos-att-ai-input"
              aria-label={`Ask AI about ${filename}`}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask about due date, total, key terms…"
            />
            <button
              type="submit"
              className="mailos-btn-accent mailos-att-ai-submit"
              disabled={analyze.isPending}
            >
              {analyze.isPending ? (
                <>
                  <Loader2 size={11} className="mailos-spin" aria-hidden="true" />
                  Reading…
                </>
              ) : (
                "Ask"
              )}
            </button>
          </form>

          <AttachmentAiResult
            isPending={analyze.isPending}
            filename={filename}
            error={lastError}
            answer={answer}
            onRetry={() => runAnalysis()}
          />
        </div>
      ) : null}
    </div>
  );
}
