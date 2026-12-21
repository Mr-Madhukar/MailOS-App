"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Calendar, Check, Copy, ExternalLink, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "~/trpc/client";

/** Settings panel for the lightweight public /book/[slug] scheduling link. */
export function BookingLinkSettings() {
  const utils = trpc.useUtils();
  const settingsQuery = trpc.booking.getSettings.useQuery({});
  const [enabled, setEnabled] = useState(false);
  const [slug, setSlug] = useState("");
  const [title, setTitle] = useState("");
  const [duration, setDuration] = useState(30);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!settingsQuery.data) return;
    setEnabled(settingsQuery.data.bookingEnabled);
    setSlug(settingsQuery.data.bookingSlug ?? "");
    setTitle(settingsQuery.data.bookingTitle ?? "");
    setDuration(settingsQuery.data.bookingDurationMinutes ?? 30);
  }, [settingsQuery.data]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const save = trpc.booking.updateSettings.useMutation({
    onSuccess: async () => {
      await utils.booking.getSettings.invalidate();
      toast.success("Booking link settings saved");
    },
    onError: (e) => toast.error(e.message),
  });

  const normalizedSlug = slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
  const publicUrl = normalizedSlug ? `/book/${encodeURIComponent(normalizedSlug)}` : null;

  const isDirty =
    settingsQuery.data !== undefined &&
    (enabled !== settingsQuery.data.bookingEnabled ||
      normalizedSlug !== (settingsQuery.data.bookingSlug ?? "") ||
      title.trim() !== (settingsQuery.data.bookingTitle ?? "") ||
      duration !== (settingsQuery.data.bookingDurationMinutes ?? 30));

  const handleSave = (event: React.FormEvent) => {
    event.preventDefault();
    save.mutate({
      bookingEnabled: enabled,
      bookingSlug: normalizedSlug || null,
      bookingTitle: title.trim() || null,
      bookingDurationMinutes: duration,
    });
  };

  const handleCopy = () => {
    if (!publicUrl) return;
    const full = `${window.location.origin}${publicUrl}`;
    void navigator.clipboard.writeText(full).then(() => {
      setCopied(true);
      toast.success("Booking link copied");
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <section className="mailos-set-section">
      <div className="mailos-set-head">
        <div className="mailos-set-head-copy">
          <h2>Public Booking Link</h2>
          <p>
            Share a clean link where anyone can request an open slot. Every request lands in your{" "}
            <strong style={{ color: "var(--mailos-text)" }}>Queue</strong> for approval first.
          </p>
        </div>
        <span className="mailos-set-status" data-on={enabled}>
          {enabled ? "Active" : "Off"}
        </span>
      </div>

      <form className="mailos-set-row mailos-set-card-col" onSubmit={handleSave}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div>
            <strong style={{ fontSize: 13.5, display: "block" }}>Enable public booking page</strong>
            <span className="mailos-set-field-hint">
              Shows only open time blocks — never your email or private event titles.
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="Enable public booking page"
            className="mailos-rule-switch"
            data-on={enabled ? "true" : "false"}
            onClick={() => setEnabled((prev) => !prev)}
          />
        </div>

        <div className="mailos-set-grid-2">
          <div>
            <label className="mailos-set-label" htmlFor="booking-slug">
              Link slug
            </label>
            <div className="mailos-set-slug-group">
              <span className="mailos-set-slug-prefix">/book/</span>
              <input
                id="booking-slug"
                className="mailos-set-input"
                placeholder="your-name"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <p className="mailos-set-field-hint">Lowercase letters, numbers, and hyphens (3–41 chars).</p>
          </div>
          <div>
            <label className="mailos-set-label" htmlFor="booking-duration">
              Default duration
            </label>
            <select
              id="booking-duration"
              className="mailos-set-input mailos-set-select"
              value={duration}
              onChange={(e) => setDuration(Number(e.target.value))}
            >
              <option value={15}>15 minutes</option>
              <option value={30}>30 minutes</option>
              <option value={45}>45 minutes</option>
              <option value={60}>60 minutes</option>
            </select>
          </div>
        </div>

        <div>
          <label className="mailos-set-label" htmlFor="booking-title">
            Meeting title
          </label>
          <input
            id="booking-title"
            className="mailos-set-input"
            placeholder="e.g. Quick 30-min intro call"
            value={title}
            maxLength={120}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>

        <div className="mailos-set-footer">
          {enabled && publicUrl ? (
            <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <Link
                href={publicUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mailos-set-link-pill"
              >
                <Calendar size={12} aria-hidden="true" />
                <span>{publicUrl}</span>
                <ExternalLink size={11} aria-hidden="true" style={{ opacity: 0.7 }} />
              </Link>
              <button
                type="button"
                className="mailos-btn-ghost mailos-set-copy-btn"
                onClick={handleCopy}
              >
                {copied ? <Check size={12} color="#34d399" /> : <Copy size={12} />}
                {copied ? "Copied" : "Copy link"}
              </button>
            </div>
          ) : (
            <span className="mailos-set-field-hint" style={{ margin: 0 }}>
              {enabled ? "Pick a slug to generate your link." : "Turn on to share your link."}
            </span>
          )}

          <button
            type="submit"
            className="mailos-btn-accent"
            disabled={save.isPending || (settingsQuery.data !== undefined && !isDirty)}
            style={{ opacity: !settingsQuery.data || isDirty ? 1 : 0.55 }}
          >
            {save.isPending ? (
              <>
                <Loader2 size={13} className="mailos-spin" aria-hidden="true" style={{ marginRight: 6 }} />
                Saving…
              </>
            ) : (
              "Save booking link"
            )}
          </button>
        </div>
      </form>
    </section>
  );
}
