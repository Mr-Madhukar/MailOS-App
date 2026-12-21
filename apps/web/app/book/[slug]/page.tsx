"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Calendar,
  CalendarX2,
  CheckCircle2,
  Clock,
  Globe,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { MailosLogoMark, MailosWordmark } from "~/components/mailos/mailos-logo";
import { trpc } from "~/trpc/client";

type SlotItem = { startIso: string; endIso: string; label: string };

type DayGroup = {
  dayKey: string;
  dayHeading: string;
  slots: Array<SlotItem & { timeLabel: string }>;
};

function groupSlotsByDay(slots: SlotItem[], timeZone: string): DayGroup[] {
  const dayFmt = new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone,
  });
  const keyFmt = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone,
  });
  const timeFmt = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  });

  const map = new Map<string, DayGroup>();
  for (const slot of slots) {
    const startDate = new Date(slot.startIso);
    const endDate = new Date(slot.endIso);
    const valid = !Number.isNaN(startDate.getTime()) && !Number.isNaN(endDate.getTime());
    const dayKey = valid ? keyFmt.format(startDate) : "other";
    const dayHeading = valid ? dayFmt.format(startDate) : "Available";
    const timeLabel = valid ? `${timeFmt.format(startDate)} – ${timeFmt.format(endDate)}` : slot.label;

    let group = map.get(dayKey);
    if (!group) {
      group = { dayKey, dayHeading, slots: [] };
      map.set(dayKey, group);
    }
    group.slots.push({ ...slot, timeLabel });
  }
  return Array.from(map.values());
}

function BrandHeader() {
  return (
    <Link href="/" className="mailos-book-brand" aria-label="MailOS home">
      <MailosLogoMark size={24} />
      <MailosWordmark size="sm" />
    </Link>
  );
}

/** Public zero-PII booking page backed by MailOS Queue approval. */
export default function PublicBookingPage() {
  const params = useParams<{ slug: string }>();
  const slug = (params.slug ?? "").toLowerCase();
  const [timeZone, setTimeZone] = useState("UTC");

  useEffect(() => {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (detected) setTimeZone(detected);
  }, []);

  const pageQuery = trpc.booking.getPublicPage.useQuery(
    { slug, timeZone },
    { enabled: slug.length >= 3, retry: false },
  );

  const [selected, setSelected] = useState<SlotItem | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const requestSlot = trpc.booking.requestSlot.useMutation({
    onSuccess: (res) => {
      setSubmitted(true);
      toast.success(res.message);
    },
    onError: (e) => toast.error(e.message),
  });

  const dayGroups = useMemo(
    () => groupSlotsByDay(pageQuery.data?.slots ?? [], timeZone),
    [pageQuery.data?.slots, timeZone],
  );

  const resetBooking = () => {
    setSubmitted(false);
    setSelected(null);
    setNote("");
  };

  if (pageQuery.isLoading) {
    return (
      <>
        <BrandHeader />
        <main className="mailos-book-card" aria-busy="true" aria-label="Loading booking availability">
          <div className="mailos-book-aside">
            <div className="mailos-book-skeleton" style={{ width: "45%", height: 14 }} />
            <div className="mailos-book-skeleton" style={{ width: "85%", height: 28 }} />
            <div className="mailos-book-skeleton" style={{ width: "60%", height: 16 }} />
          </div>
          <div className="mailos-book-main">
            <div className="mailos-book-skeleton" style={{ width: "36%", height: 16 }} />
            <div className="mailos-book-slot-grid">
              <div className="mailos-book-skeleton" />
              <div className="mailos-book-skeleton" />
              <div className="mailos-book-skeleton" />
              <div className="mailos-book-skeleton" />
            </div>
          </div>
        </main>
      </>
    );
  }

  if (pageQuery.isError || !pageQuery.data) {
    return (
      <>
        <BrandHeader />
        <main className="mailos-book-card mailos-book-card-single">
          <div className="mailos-book-icon-badge" aria-hidden="true">
            <CalendarX2 size={22} />
          </div>
          <h1 className="mailos-book-title">Booking link unavailable</h1>
          <p className="mailos-book-host" style={{ marginTop: 8, lineHeight: 1.6 }}>
            This scheduling page doesn&apos;t exist or has been turned off by its owner.
          </p>
        </main>
      </>
    );
  }

  const data = pageQuery.data;

  if (submitted && selected) {
    return (
      <>
        <BrandHeader />
        <main className="mailos-book-card mailos-book-card-single">
          <output style={{ display: "block" }}>
            <div className="mailos-book-icon-badge" data-tone="success" aria-hidden="true">
              <CheckCircle2 size={24} />
            </div>
            <h1 className="mailos-book-title">Request sent</h1>
            <p className="mailos-book-host" style={{ marginTop: 10, lineHeight: 1.6 }}>
              Your request for <strong style={{ color: "var(--mailos-text)" }}>{data.title}</strong> with{" "}
              <strong style={{ color: "var(--mailos-text)" }}>{data.displayName}</strong> is awaiting
              confirmation.
            </p>
            <div className="mailos-book-selected-chip" style={{ justifyContent: "center", marginTop: 18 }}>
              <Calendar size={14} aria-hidden="true" />
              <span>{selected.label}</span>
            </div>
            <p className="mailos-set-field-hint" style={{ marginTop: 12 }}>
              A calendar invite will be sent to {email.trim()} once approved.
            </p>
            <button
              type="button"
              className="mailos-btn-ghost"
              style={{ marginTop: 20, width: "100%", padding: "10px 16px" }}
              onClick={resetBooking}
            >
              Request a different slot
            </button>
          </output>
        </main>
      </>
    );
  }

  return (
    <>
      <BrandHeader />
      <main className="mailos-book-card">
        <aside className="mailos-book-aside">
          <p className="mailos-book-host">{data.displayName}</p>
          <h1 className="mailos-book-title">{data.title}</h1>
          <ul className="mailos-book-meta-list">
            <li className="mailos-book-meta-item">
              <Clock size={14} aria-hidden="true" />
              <span>{data.durationMinutes} min</span>
            </li>
            <li className="mailos-book-meta-item">
              <Globe size={14} aria-hidden="true" />
              <span>{timeZone}</span>
            </li>
          </ul>
          <div className="mailos-book-trust">
            <ShieldCheck size={14} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              Requests are reviewed before a calendar invite is sent — your email stays private.
            </span>
          </div>
        </aside>

        <section className="mailos-book-main">
          {selected ? (
            <>
              <div className="mailos-book-section-head">
                <h2>Enter your details</h2>
                <button
                  type="button"
                  className="mailos-btn-ghost mailos-set-copy-btn"
                  onClick={() => setSelected(null)}
                >
                  <ArrowLeft size={12} aria-hidden="true" />
                  Change time
                </button>
              </div>

              <div className="mailos-book-selected-chip">
                <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                  <Calendar size={14} aria-hidden="true" />
                  <strong>{selected.label}</strong>
                </span>
                <span className="mailos-mono-tag">{data.durationMinutes}m</span>
              </div>

              <form
                className="mailos-book-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  requestSlot.mutate({
                    slug,
                    attendeeName: name.trim(),
                    attendeeEmail: email.trim(),
                    note: note.trim() || undefined,
                    startIso: selected.startIso,
                    endIso: selected.endIso,
                    timeZone,
                  });
                }}
              >
                <div>
                  <label className="mailos-set-label" htmlFor="booking-guest-name">
                    Your name
                  </label>
                  <input
                    id="booking-guest-name"
                    type="text"
                    required
                    className="mailos-set-input"
                    placeholder="Priya Sharma"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mailos-set-label" htmlFor="booking-guest-email">
                    Email address
                  </label>
                  <input
                    id="booking-guest-email"
                    type="email"
                    required
                    className="mailos-set-input"
                    placeholder="you@company.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mailos-set-label" htmlFor="booking-guest-note">
                    Note (optional)
                  </label>
                  <textarea
                    id="booking-guest-note"
                    rows={3}
                    maxLength={500}
                    className="mailos-set-input mailos-book-textarea"
                    placeholder="What would you like to cover?"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </div>
                <button
                  type="submit"
                  className="mailos-btn-primary"
                  disabled={requestSlot.isPending}
                  style={{ width: "100%", marginTop: 4, padding: "11px 16px" }}
                >
                  {requestSlot.isPending ? (
                    <>
                      <Loader2 size={14} className="mailos-spin" aria-hidden="true" />
                      Sending request…
                    </>
                  ) : (
                    "Request this slot"
                  )}
                </button>
              </form>
            </>
          ) : (
            <>
              <div className="mailos-book-section-head">
                <h2>Select a time</h2>
                <span className="mailos-mono-tag">
                  {data.slots.length} open slot{data.slots.length === 1 ? "" : "s"}
                </span>
              </div>

              {!data.calendarConnected || dayGroups.length === 0 ? (
                <output className="mailos-empty-panel" style={{ display: "block" }}>
                  <CalendarX2 size={20} style={{ margin: "0 auto 8px", opacity: 0.7 }} aria-hidden="true" />
                  <p style={{ margin: 0, fontSize: 13.5 }}>
                    No open slots are available right now. Please check back later.
                  </p>
                </output>
              ) : (
                dayGroups.map((group) => (
                  <div key={group.dayKey} className="mailos-book-day-group">
                    <h3 className="mailos-book-day-label">{group.dayHeading}</h3>
                    <div className="mailos-book-slot-grid">
                      {group.slots.map((slot) => (
                        <button
                          key={slot.startIso}
                          type="button"
                          className="mailos-book-slot"
                          data-selected="false"
                          aria-pressed={false}
                          onClick={() => setSelected(slot)}
                        >
                          {slot.timeLabel}
                        </button>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </>
          )}
        </section>
      </main>
      <footer className="mailos-book-footer">
        Scheduling powered by MailOS
      </footer>
    </>
  );
}
