"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Menu, X } from "lucide-react";
import { GithubIcon, MailosLogoMark, MailosWordmark } from "./mailos-logo";
import { useMailosAuth } from "./mailos-auth-provider";
import { useMailosUser } from "~/components/app/use-mailos-user";

const NAV = [
  { label: "How it works", href: "#how" },
  { label: "Workflows", href: "#workflows" },
  { label: "Integrations", href: "#integrations" },
  { label: "Agent", href: "#agent" },
  { label: "FAQ", href: "#faq" },
];

export function MailosNav() {
  const { openAuth } = useMailosAuth();
  const { user, isLoading } = useMailosUser();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const closeMenu = () => setMenuOpen(false);

  return (
    <header className="mailos-nav">
      <div className="mailos-nav-inner">
        <Link
          href="/"
          className="mailos-nav-brand"
          onClick={closeMenu}
        >
          <MailosLogoMark size={26} />
          <MailosWordmark size="sm" />
        </Link>

        <nav className="mailos-nav-links" aria-label="Primary">
          {NAV.map((item) => (
            <a key={item.label} href={item.href} className="mailos-nav-link">
              {item.label}
            </a>
          ))}
        </nav>

        <div className="mailos-nav-actions">
          <a
            href="https://github.com"
            target="_blank"
            rel="noreferrer"
            aria-label="GitHub"
            className="mailos-nav-icon-btn"
          >
            <GithubIcon size={15} />
          </a>
          {user ? (
            <Link href="/inbox" className="mailos-btn-accent mailos-nav-cta" onClick={closeMenu}>
              <span className="mailos-nav-cta-text">Open MailOS</span>
              <ArrowRight size={15} />
            </Link>
          ) : (
            <>
              <button
                type="button"
                className="mailos-btn-ghost mailos-nav-login"
                onClick={() => {
                  closeMenu();
                  openAuth("sign-in");
                }}
                style={{ opacity: isLoading ? 0.7 : 1 }}
              >
                Log in
              </button>
              <button
                type="button"
                className="mailos-btn-accent mailos-nav-cta"
                onClick={() => {
                  closeMenu();
                  openAuth("sign-in");
                }}
              >
                <span className="mailos-nav-cta-text">Connect Gmail</span>
              </button>
            </>
          )}
          <button
            type="button"
            className="mailos-nav-menu-btn"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>

      {menuOpen ? (
        <>
          <button
            type="button"
            className="mailos-nav-mobile-backdrop"
            aria-label="Close menu"
            onClick={closeMenu}
          />
          <nav className="mailos-nav-mobile-panel" aria-label="Mobile">
            {NAV.map((item) => (
              <a
                key={item.label}
                href={item.href}
                className="mailos-nav-mobile-link"
                onClick={closeMenu}
              >
                {item.label}
              </a>
            ))}
            <a href="/privacy" className="mailos-nav-mobile-link" onClick={closeMenu}>
              Privacy Policy
            </a>
            {user ? (
              <Link href="/inbox" className="mailos-btn-accent" onClick={closeMenu}>
                Open MailOS
              </Link>
            ) : (
              <button
                type="button"
                className="mailos-btn-accent"
                onClick={() => {
                  closeMenu();
                  openAuth("sign-in");
                }}
              >
                Connect Gmail
              </button>
            )}
          </nav>
        </>
      ) : null}
    </header>
  );
}
