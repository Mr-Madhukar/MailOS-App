"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import {
  Inbox,
  Calendar,
  Settings,
  Search,
  LogOut,
  ChevronsUpDown,
  PanelsTopLeft,
  ListChecks,
  Bot,
  BarChart2,
  Menu,
  X,
  Sun,
} from "lucide-react";

import { trpc } from "~/trpc/client";
import { MailosWordmark } from "~/components/mailos/mailos-logo";
import { MailosCommand } from "./mailos-command";
import { ShortcutsHelp } from "./shortcuts-help";
import { MailosGmailConnect, MailosGmailConnectMenuItem } from "./mailos-gmail-connect";
import { MailosCalendarConnect } from "./mailos-calendar-connect";
import { useMailosUser, initials } from "./use-mailos-user";
import { useSyncEvents } from "~/hooks/use-sync-events";
import { DemoBar } from "./demo-bar";

const NAV = [
  { label: "Brief", href: "/brief", icon: Sun },
  { label: "Inbox", href: "/inbox", icon: Inbox },
  { label: "Queue", href: "/queue", icon: ListChecks },
  { label: "Calendar", href: "/calendar", icon: Calendar },
  { label: "Agent", href: "/agent", icon: Bot },
  { label: "Analytics", href: "/analytics", icon: BarChart2 },
];

const PAGE_META: Record<string, { title: string; sub: string }> = {
  "/brief": { title: "Daily Brief", sub: "Your plan for today — at a glance" },
  "/inbox": { title: "Inbox", sub: "Triage what matters" },
  "/queue": { title: "Queue", sub: "Approve before anything sends" },
  "/calendar": { title: "Calendar", sub: "Schedule without switching tabs" },
  "/agent": { title: "Agent", sub: "AI assistant — always through Queue" },
  "/analytics": { title: "Analytics", sub: "Queue activity & trends" },
  "/settings": { title: "Settings", sub: "Account & connections" },
};

export function MailosAppShell({ children }: Readonly<{ children: ReactNode }>) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, isLoading, isError } = useMailosUser();
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const utils = trpc.useUtils();
  const queueCountQuery = trpc.queue.pendingCount.useQuery({});
  const queueCount = queueCountQuery.data?.count ?? 0;
  useSyncEvents();

  const logout = trpc.auth.logout.useMutation({
    onSettled: async () => {
      await utils.auth.me.reset();
      window.location.assign("/");
    },
  });

  useEffect(() => {
    if (!isLoading && isError) {
      const next = encodeURIComponent(pathname || "/inbox");
      router.replace(`/sign-in?next=${next}`);
    }
  }, [isLoading, isError, pathname, router]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
        return;
      }

      if (e.key === "?" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const navLinks = (
    <>
      <span className="mailos-app-nav-label">Workspace</span>
      {NAV.map((item) => {
        const active = pathname === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            className="mailos-app-nav-item"
            data-active={active}
            onClick={() => setMobileNavOpen(false)}
          >
            <item.icon size={16} />
            {item.label}
            {item.href === "/queue" && queueCount > 0 && (
              <span className="mailos-app-nav-count">{queueCount}</span>
            )}
          </Link>
        );
      })}

      <span className="mailos-app-nav-label">Account</span>
      <Link
        href="/settings"
        className="mailos-app-nav-item"
        data-active={pathname === "/settings"}
        onClick={() => setMobileNavOpen(false)}
      >
        <Settings size={16} />
        Settings
      </Link>
      <Link href="/" className="mailos-app-nav-item" onClick={() => setMobileNavOpen(false)}>
        <PanelsTopLeft size={16} />
        Landing page
      </Link>
    </>
  );

  if (isLoading || isError || !user) {
    return (
      <div className="mailos-page mailos-app-splash" suppressHydrationWarning>
        <div className="mailos-app-spinner" aria-label="Loading" suppressHydrationWarning />
      </div>
    );
  }

  const meta = PAGE_META[pathname ?? "/inbox"] ?? { title: "MailOS", sub: "" };

  return (
    <div className="mailos-page mailos-app" suppressHydrationWarning>
      {mobileNavOpen ? (
        <button
          type="button"
          className="mailos-app-mobile-backdrop"
          aria-label="Close navigation"
          onClick={() => setMobileNavOpen(false)}
        />
      ) : null}

      <aside className="mailos-app-side" data-open={mobileNavOpen ? "true" : undefined}>
        <div className="mailos-app-side-head">
          <Link href="/inbox" className="mailos-app-side-brand" onClick={() => setMobileNavOpen(false)}>
            <Image src="/mailos-logo.svg" alt="MailOS" width={24} height={24} priority />
            <MailosWordmark size="sm" />
          </Link>
          <button
            type="button"
            className="mailos-app-mobile-close"
            aria-label="Close menu"
            onClick={() => setMobileNavOpen(false)}
          >
            <X size={16} />
          </button>
        </div>

        <nav className="mailos-app-nav">{navLinks}</nav>

        <div className="mailos-app-user" ref={menuRef}>
          {menuOpen && (
            <div className="mailos-app-menu">
              <Link href="/settings" className="mailos-app-menu-item" onClick={() => setMenuOpen(false)}>
                <Settings size={14} />
                Settings
              </Link>
              <MailosGmailConnectMenuItem onNavigate={() => setMenuOpen(false)} />
              <div className="mailos-app-menu-sep" />
              <button
                type="button"
                className="mailos-app-menu-item"
                data-danger="true"
                onClick={() => logout.mutate({})}
                disabled={logout.isPending}
              >
                <LogOut size={14} />
                {logout.isPending ? "Signing out…" : "Sign out"}
              </button>
            </div>
          )}

          <button type="button" className="mailos-app-user-btn" onClick={() => setMenuOpen((v) => !v)}>
            <span className="mailos-app-avatar">
              {user.profileImageUrl ? (
                // Remote Google avatar; next/image remote config is overkill for a 28px chip.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={user.profileImageUrl} alt="" />
              ) : (
                initials(user.displayName ?? user.fullName, user.email)
              )}
            </span>
            <span className="mailos-app-user-meta">
              <span className="mailos-app-user-name">{user.displayName || user.fullName || "MailOS user"}</span>
            </span>
            <ChevronsUpDown size={15} style={{ color: "var(--mailos-dim)", flexShrink: 0 }} />
          </button>
        </div>
      </aside>

      <div className="mailos-app-main">
        <header className="mailos-app-topbar">
          <button
            type="button"
            className="mailos-app-mobile-menu-btn mailos-app-iconbtn"
            aria-label="Open navigation"
            onClick={() => setMobileNavOpen(true)}
          >
            <Menu size={16} />
          </button>

          <button
            type="button"
            className="mailos-app-mobile-cmd mailos-app-iconbtn"
            aria-label="Open command palette"
            onClick={() => setCmdOpen(true)}
          >
            <Search size={16} />
          </button>

          <span className="mailos-app-title">
            {meta.title}
            {meta.sub && <span className="mailos-app-title-sub">{meta.sub}</span>}
          </span>

          <button type="button" className="mailos-app-search" onClick={() => setCmdOpen(true)}>
            <Search size={14} />
            <span>Search commands…</span>
            <span className="mailos-app-search-kbd">
              <kbd className="mailos-app-kbd">⌘</kbd>
              <kbd className="mailos-app-kbd">K</kbd>
            </span>
          </button>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
            <MailosCalendarConnect />
            <MailosGmailConnect />
          </div>
        </header>

        <DemoBar email={user.email} />
        <main className="mailos-app-content">{children}</main>
      </div>

      <MailosCommand
        open={cmdOpen}
        onCloseAction={() => setCmdOpen(false)}
        onShowShortcutsAction={() => setShortcutsOpen(true)}
      />
      <ShortcutsHelp open={shortcutsOpen} onCloseAction={() => setShortcutsOpen(false)} />
    </div>
  );
}
