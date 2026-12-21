"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Bot, Calendar, CheckCircle2, Mail, Sparkles, Zap } from "lucide-react";
import { Reveal } from "./mailos-reveal";

type Slide = {
  id: string;
  title: string;
  desc: string;
  back: ReactNode;
  front: ReactNode;
};

function Window({ title, children, accent = false }: Readonly<{ title: string; children: ReactNode; accent?: boolean }>) {
  return (
    <div className="mailos-show-window" data-accent={accent}>
      <div className="mailos-show-window-head">
        <span className="mailos-rotator-dot" />
        <span className="mailos-rotator-dot" />
        <span style={{ marginLeft: 8, fontFamily: "var(--mailos-mono)", fontSize: 10, color: "var(--mailos-dim)" }}>
          {title}
        </span>
      </div>
      <div className="mailos-show-window-body">{children}</div>
    </div>
  );
}

function SkelBar({ w, strong = false }: Readonly<{ w: string; strong?: boolean }>) {
  return <span className="mailos-skel-bar" style={{ width: w, opacity: strong ? 0.8 : undefined }} />;
}

const SLIDES: Slide[] = [
  {
    id: "webhook",
    title: "Mail lands, MailOS already knows",
    desc: "Corsair webhooks push every change into Postgres the moment it happens — no polling, no refresh button.",
    back: (
      <Window title="corsair · events">
        <div className="mailos-rotator-stack mailos-rotator-stack--log">
          <div className="mailos-rotator-log"><span>gmail.message.created</span><span className="mailos-rotator-log-ok">200</span></div>
          <div className="mailos-rotator-log"><span>gmail.thread.updated</span><span className="mailos-rotator-log-ok">200</span></div>
          <div className="mailos-rotator-log" style={{ opacity: 0.4 }}><span>calendar.event.updated</span><span>…</span></div>
        </div>
      </Window>
    ),
    front: (
      <Window title="mailos · inbox" accent>
        <div className="mailos-rotator-stack">
          <div className="mailos-rotator-row" style={{ borderColor: "rgba(96,165,250,0.35)" }}>
            <Zap size={13} color="var(--mailos-accent-bright)" style={{ flexShrink: 0 }} />
            <div style={{ display: "flex", flexDirection: "column", gap: 7, flex: 1 }}>
              <SkelBar w="62%" strong />
              <SkelBar w="38%" />
            </div>
            <span className="mailos-rotator-chip mailos-rotator-chip--hot">cached</span>
          </div>
          <div className="mailos-rotator-row" style={{ opacity: 0.55 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 7, flex: 1 }}>
              <SkelBar w="54%" />
              <SkelBar w="32%" />
            </div>
          </div>
        </div>
      </Window>
    ),
  },
  {
    id: "rank",
    title: "AI ranks it, drafts wait for you",
    desc: "Every thread gets a priority score and a context-aware draft — queued, never auto-sent.",
    back: (
      <Window title="thread · scoring">
        <div className="mailos-rotator-stack">
          <div className="mailos-rotator-row">
            <div style={{ display: "flex", flexDirection: "column", gap: 7, flex: 1 }}>
              <SkelBar w="66%" strong />
              <SkelBar w="42%" />
            </div>
            <span className="mailos-rotator-chip mailos-rotator-chip--hot">High</span>
          </div>
          <div className="mailos-rotator-row" style={{ opacity: 0.6 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 7, flex: 1 }}>
              <SkelBar w="50%" />
              <SkelBar w="30%" />
            </div>
            <span className="mailos-rotator-chip">Low</span>
          </div>
        </div>
      </Window>
    ),
    front: (
      <Window title="thread · ai" accent>
        <div className="mailos-rotator-stack">
          {[
            { icon: Sparkles, label: "Rank priority" },
            { icon: Mail, label: "Draft reply" },
            { icon: Bot, label: "Summarize thread" },
          ].map((row, i) => (
            <div key={row.label} className="mailos-hero-cmd-row" data-first={i === 0} style={{ border: "1px solid var(--mailos-line-soft)", borderRadius: 9 }}>
              <span className="mailos-hero-cmd-icon" style={{ width: 24, height: 24 }}>
                <row.icon size={12} />
              </span>
              <span style={{ fontSize: 12.5, fontWeight: 500 }}>{row.label}</span>
              <span className="mailos-rotator-chip" style={{ marginLeft: "auto" }}>AI</span>
            </div>
          ))}
        </div>
      </Window>
    ),
  },
  {
    id: "approve",
    title: "You approve, everything ships",
    desc: "One tap: the reply sends and the invite lands on Google Calendar. Human in the loop, always.",
    back: (
      <Window title="thread · queue">
        <div className="mailos-rotator-stack">
          <div className="mailos-rotator-row">
            <Mail size={13} style={{ opacity: 0.5, flexShrink: 0 }} />
            <div style={{ display: "flex", flexDirection: "column", gap: 7, flex: 1 }}>
              <SkelBar w="58%" strong />
            </div>
            <span className="mailos-rotator-chip">Draft</span>
          </div>
          <div className="mailos-rotator-row">
            <Calendar size={13} style={{ opacity: 0.5, flexShrink: 0 }} />
            <div style={{ display: "flex", flexDirection: "column", gap: 7, flex: 1 }}>
              <SkelBar w="44%" />
            </div>
            <span className="mailos-rotator-chip">Invite</span>
          </div>
        </div>
      </Window>
    ),
    front: (
      <Window title="thread · done" accent>
        <div className="mailos-rotator-stack">
          <div className="mailos-show-done">
            <CheckCircle2 size={15} color="var(--mailos-accent-bright)" />
            <span>Reply sent</span>
          </div>
          <div className="mailos-show-done">
            <CheckCircle2 size={15} color="var(--mailos-accent-bright)" />
            <span>Invite on calendar — Tue 10:00</span>
          </div>
          <p style={{ fontSize: 11.5, color: "var(--mailos-dim)", paddingTop: 4 }}>
            Approved once · executed via Corsair
          </p>
        </div>
      </Window>
    ),
  },
];

const SLIDE_MS = 4200;

export function MailosShowcase() {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const t = setInterval(() => setActive((p) => (p + 1) % SLIDES.length), SLIDE_MS);
    return () => clearInterval(t);
  }, [paused]);

  const slide = SLIDES[active] ?? SLIDES[0]!;

  return (
    <section className="mailos-shell mailos-section">
      <div className="mailos-frame" style={{ padding: "72px 32px" }}>
        <Reveal style={{ textAlign: "center", marginBottom: 40 }}>
          <span className="mailos-eyebrow">Automation</span>
          <h2 className="mailos-h2" style={{ marginTop: 16 }}>
            From webhook to sent — hands off
          </h2>
        </Reveal>

        <div
          className="mailos-show-stage"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
        >
          <div key={`b-${active}`} className="mailos-show-back">
            {slide.back}
          </div>
          <div key={`f-${active}`} className="mailos-show-front">
            {slide.front}
          </div>
        </div>

        <div className="mailos-show-caption" key={`c-${active}`}>
          <h3 style={{ fontSize: 16, fontWeight: 600, letterSpacing: "-0.02em" }}>{slide.title}</h3>
          <p style={{ marginTop: 8, fontSize: 13.5, lineHeight: 1.65, color: "var(--mailos-muted)", maxWidth: 440, marginInline: "auto" }}>
            {slide.desc}
          </p>
        </div>

        <div className="mailos-show-segments" role="tablist" aria-label="Automation steps">
          {SLIDES.map((s, i) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={i === active}
              className="mailos-show-segment"
              data-active={i === active}
              onClick={() => setActive(i)}
            >
              <span
                className="mailos-show-segment-fill"
                data-active={i === active && !paused}
                style={{ animationDuration: `${SLIDE_MS}ms` }}
              />
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
