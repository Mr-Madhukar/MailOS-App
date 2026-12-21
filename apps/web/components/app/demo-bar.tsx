"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Bot, Calendar, FlaskConical, Mail, Sparkles, X } from "lucide-react";
import { useDemoMode, type DemoFeature } from "~/hooks/use-demo-mode";

interface DemoBarProps {
  email: string | null | undefined;
}

const FEATURE_LINKS: { feature: DemoFeature; href: string; icon: typeof Bot }[] = [
  { feature: "agent", href: "/agent", icon: Bot },
  { feature: "calendar", href: "/calendar", icon: Calendar },
  { feature: "mail", href: "/inbox", icon: Sparkles },
];

function getFeatureState(isExhausted: boolean, remaining: number): "exhausted" | "low" | "ok" {
  if (isExhausted) return "exhausted";
  if (remaining <= 1) return "low";
  return "ok";
}

export function DemoBar({ email }: Readonly<DemoBarProps>) {
  const { isDemo, limits } = useDemoMode(email);
  const [dismissed, setDismissed] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    if (sessionStorage.getItem("thread_demo_bar_dismissed") === "1") {
      setDismissed(true);
    }
  }, []);

  if (!mounted || !isDemo || dismissed) return null;

  const handleDismiss = () => {
    setDismissed(true);
    sessionStorage.setItem("thread_demo_bar_dismissed", "1");
  };

  const allExhausted = FEATURE_LINKS.every(({ feature }) => limits[feature].isExhausted);

  return (
    <output className="mailos-demo-bar" aria-label="Demo workspace">
      <div className="mailos-demo-bar-main">
        <FlaskConical size={13} className="mailos-demo-bar-icon" aria-hidden />
        <span className="mailos-demo-bar-label">Demo limits</span>
        <span className="mailos-demo-bar-sep" aria-hidden />
        <div className="mailos-demo-bar-features">
          {FEATURE_LINKS.map(({ feature, href, icon: Icon }) => {
            const state = limits[feature];
            return (
              <Link
                key={feature}
                href={href}
                className="mailos-demo-bar-feature"
                data-state={getFeatureState(state.isExhausted, state.remaining)}
              >
                <Icon size={11} />
                {state.label} {state.remaining}/{state.limit}
              </Link>
            );
          })}
        </div>
        {allExhausted ? (
          <span className="mailos-demo-bar-count" data-state="exhausted">
            All demo AI used
          </span>
        ) : null}
      </div>
      <div className="mailos-demo-bar-actions">
        <Link href="/settings" className="mailos-demo-bar-cta">
          <Mail size={12} />
          Connect Gmail
        </Link>
        <button type="button" className="mailos-demo-bar-dismiss" aria-label="Dismiss" onClick={handleDismiss}>
          <X size={12} />
        </button>
      </div>
    </output>
  );
}
