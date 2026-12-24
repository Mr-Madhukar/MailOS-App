"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Mail, Calendar, ShieldCheck, User, CheckCircle2, LogOut, ListChecks, Unlink } from "lucide-react";

import { trpc } from "~/trpc/client";
import { useMailosUser, initials } from "~/components/app/use-mailos-user";
import { useDemoMode } from "~/hooks/use-demo-mode";
import { SnippetsManager } from "~/components/app/snippets-manager";
import { BookingLinkSettings } from "~/components/app/booking-link-settings";
import { MailRulesManager } from "~/components/app/mail-rules-manager";
import { PlaybooksManager } from "~/components/app/playbooks-manager";

interface ConnectionRowProps {
  readonly connected: boolean;
  readonly connectHref: string;
  readonly connectedLabel: string;
  readonly onDisconnect: () => void;
  readonly disconnecting?: boolean;
  readonly demoBlocked?: boolean;
  readonly demoBlockedHint?: string;
}

function ConnectionRow({
  connected,
  connectHref,
  connectedLabel,
  onDisconnect,
  disconnecting,
  demoBlocked,
  demoBlockedHint,
}: Readonly<ConnectionRowProps>) {
  if (connected) {
    return (
      <div className="mailos-set-row-actions">
        <span className="mailos-set-status" data-on={true}>
          {connectedLabel}
        </span>
        <button
          type="button"
          className="mailos-btn-ghost mailos-set-disconnect"
          disabled={disconnecting}
          onClick={onDisconnect}
        >
          <Unlink size={12} />
          {disconnecting ? "Disconnecting…" : "Disconnect"}
        </button>
      </div>
    );
  }

  if (demoBlocked) {
    return (
      <div className="mailos-set-row-actions" style={{ flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
        <a href="/sign-in" className="mailos-btn-accent" style={{ fontSize: 12, padding: "7px 12px" }}>
          Sign in to connect
        </a>
        {demoBlockedHint ? (
          <p style={{ margin: 0, fontSize: 11, lineHeight: 1.45, color: "var(--mailos-dim)", maxWidth: 220, textAlign: "right" }}>
            {demoBlockedHint}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <a href={connectHref} className="mailos-btn-accent">
      Connect
    </a>
  );
}

interface ApprovalToggleProps {
  readonly title: string;
  readonly description: string;
  readonly enabled: boolean;
  readonly onToggle: (next: boolean) => void;
  readonly disabled?: boolean;
}

function ApprovalToggle({
  title,
  description,
  enabled,
  onToggle,
  disabled,
}: Readonly<ApprovalToggleProps>) {
  return (
    <div className="mailos-set-row">
      <span className="mailos-set-row-icon">
        <ListChecks size={17} />
      </span>
      <div className="mailos-set-row-meta">
        <h4>{title}</h4>
        <p>{description}</p>
      </div>
      <button
        type="button"
        className="mailos-set-toggle"
        data-on={enabled ? "true" : "false"}
        disabled={disabled}
        onClick={() => onToggle(!enabled)}
        aria-pressed={enabled}
      >
        {enabled ? "Auto-approve" : "Queue first"}
      </button>
    </div>
  );
}

function getTwoFactorButtonLabel(isPending: boolean, isEnabled?: boolean | null): string {
  if (isPending) {
    return "Updating…";
  }
  if (isEnabled) {
    return "Disable";
  }
  return "Enable";
}

export default function SettingsPage() {
  const { user } = useMailosUser();
  const { isDemo: isDemoUser } = useDemoMode(user?.email);
  const utils = trpc.useUtils();
  const inboxStatus = trpc.inbox.connectionStatus.useQuery({});
  const calendarStatus = trpc.calendar.connectionStatus.useQuery({});
  const approvalDefaults = trpc.settings.getApprovalDefaults.useQuery({});
  const [name, setName] = useState("");

  useEffect(() => {
    if (user) setName(user.displayName || user.fullName || "");
  }, [user]);

  const saveProfile = trpc.auth.setupProfile.useMutation({
    onSuccess: async () => {
      await utils.auth.me.invalidate();
      toast.success("Profile updated");
    },
    onError: (e) => toast.error(e.message),
  });

  const toggle2FA = trpc.auth.toggle2FA.useMutation({
    onSuccess: async (res) => {
      await utils.auth.me.invalidate();
      toast.success(res.message);
    },
    onError: (e) => toast.error(e.message),
  });

  const updateApproval = trpc.settings.updateApprovalDefaults.useMutation({
    onSuccess: async () => {
      await utils.settings.getApprovalDefaults.invalidate();
      toast.success("Approval defaults updated");
    },
    onError: (e) => toast.error(e.message),
  });

  const setApprovalPref = (
    key: "autoApproveEmail" | "autoApproveAgentEmail" | "autoApproveCalendar",
    value: boolean,
  ) => {
    const current = approvalDefaults.data;
    if (!current) return;
    updateApproval.mutate({ ...current, [key]: value });
  };

  const logout = trpc.auth.logout.useMutation({
    onSettled: async () => {
      await utils.auth.me.reset();
      window.location.assign("/");
    },
  });

  const disconnectGmail = trpc.inbox.disconnectGmail.useMutation({
    onSuccess: async () => {
      await utils.inbox.connectionStatus.invalidate();
      toast.success("Gmail disconnected");
    },
    onError: (e) => toast.error(e.message),
  });

  const disconnectCalendar = trpc.calendar.disconnectCalendar.useMutation({
    onSuccess: async () => {
      await utils.calendar.connectionStatus.invalidate();
      toast.success("Google Calendar disconnected");
    },
    onError: (e) => toast.error(e.message),
  });

  if (!user) return null;

  const nameChanged = name.trim().length > 0 && name.trim() !== (user.displayName || user.fullName || "");

  return (
    <div className="mailos-app-content-narrow">
      {/* Account */}
      <section className="mailos-set-section">
        <h2>Account</h2>
        <p>Your MailOS identity. Display name is what teammates and the agent use.</p>

        <div className="mailos-set-row" style={{ alignItems: "flex-start", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14, width: "100%" }}>
            <span className="mailos-app-avatar" style={{ width: 44, height: 44, borderRadius: 10, fontSize: 16 }}>
              {user.profileImageUrl ? (
                // Remote Google avatar; next/image remote config is overkill for a 44px chip.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={user.profileImageUrl} alt="" />
              ) : (
                initials(user.displayName ?? user.fullName, user.email)
              )}
            </span>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600 }}>{user.fullName || "MailOS user"}</div>
              <div style={{ fontSize: 12.5, color: "var(--mailos-dim)" }}>{user.email}</div>
            </div>
            <span className="mailos-set-status" data-on={user.emailVerified} style={{ marginLeft: "auto" }}>
              {user.emailVerified ? "Verified" : "Unverified"}
            </span>
          </div>

          <div style={{ width: "100%" }}>
            <label className="mailos-set-label" htmlFor="displayName">
              Display name
            </label>
            <div className="mailos-set-name-row">
              <input
                id="displayName"
                className="mailos-set-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="How should we address you?"
              />
              <button
                type="button"
                className="mailos-btn-accent"
                disabled={!nameChanged || saveProfile.isPending}
                onClick={() => saveProfile.mutate({ displayName: name.trim() })}
                style={{ opacity: nameChanged ? 1 : 0.5 }}
              >
                {saveProfile.isPending ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Connections */}
      <section className="mailos-set-section">
        <h2>Connections</h2>
        <p>MailOS reads Gmail and Calendar through Corsair. Connect once — disconnect anytime.</p>

        {isDemoUser ? (
          <div className="mailos-demo-inbox-strip" style={{ marginBottom: 14 }}>
            <ShieldCheck size={13} />
            <span>
              Demo account uses sample inbox data only. Sign in with your own account to connect Gmail or Calendar.
            </span>
          </div>
        ) : null}

        <div className="mailos-set-row">
          <span className="mailos-set-row-icon">
            <Mail size={17} />
          </span>
          <div className="mailos-set-row-meta">
            <h4>Gmail</h4>
            <p>Sync threads, rank urgency, and draft replies.</p>
          </div>
          <ConnectionRow
            connected={inboxStatus.data?.gmail === "connected"}
            connectHref="/api-connect/gmail?state=/settings"
            connectedLabel="Connected"
            onDisconnect={() => disconnectGmail.mutate({})}
            disconnecting={disconnectGmail.isPending}
            demoBlocked={isDemoUser && inboxStatus.data?.gmail !== "connected"}
            demoBlockedHint="Connecting Gmail on demo@mailos.dev replaces seeded mail with a real inbox."
          />
        </div>

        <div className="mailos-set-row">
          <span className="mailos-set-row-icon">
            <Calendar size={17} />
          </span>
          <div className="mailos-set-row-meta">
            <h4>Google Calendar</h4>
            <p>Find slots and send invites through Corsair.</p>
          </div>
          <ConnectionRow
            connected={calendarStatus.data?.googlecalendar === "connected"}
            connectHref="/api-connect/calendar?state=/settings"
            connectedLabel="Connected"
            onDisconnect={() => disconnectCalendar.mutate({})}
            disconnecting={disconnectCalendar.isPending}
            demoBlocked={isDemoUser && calendarStatus.data?.googlecalendar !== "connected"}
            demoBlockedHint="Use your own account for a personal calendar connection."
          />
        </div>
      </section>

      {/* Approval defaults */}
      <section className="mailos-set-section">
        <h2>Approval defaults</h2>
        <p>
          Safe by default — everything goes to Queue. Turn on auto-approve when you trust an action type
          and want it to run immediately.
        </p>

        <ApprovalToggle
          title="Email replies (Inbox)"
          description="Replies and sends composed in Inbox."
          enabled={approvalDefaults.data?.autoApproveEmail ?? false}
          disabled={approvalDefaults.isLoading || updateApproval.isPending}
          onToggle={(value) => setApprovalPref("autoApproveEmail", value)}
        />

        <ApprovalToggle
          title="Agent-composed emails"
          description="Emails drafted or sent by MailOS Agent."
          enabled={approvalDefaults.data?.autoApproveAgentEmail ?? false}
          disabled={approvalDefaults.isLoading || updateApproval.isPending}
          onToggle={(value) => setApprovalPref("autoApproveAgentEmail", value)}
        />

        <ApprovalToggle
          title="Calendar actions"
          description="Invites, reschedules, deletes, and meeting bundles."
          enabled={approvalDefaults.data?.autoApproveCalendar ?? false}
          disabled={approvalDefaults.isLoading || updateApproval.isPending}
          onToggle={(value) => setApprovalPref("autoApproveCalendar", value)}
        />
      </section>

      {/* Security */}
      <section className="mailos-set-section">
        <h2>Security</h2>
        <p>Add a second factor for email sign-in. Google sign-in already uses Google&apos;s security.</p>

        <div className="mailos-set-row">
          <span className="mailos-set-row-icon">
            <ShieldCheck size={17} />
          </span>
          <div className="mailos-set-row-meta">
            <h4>Two-factor authentication</h4>
            <p>{user.twoFactorEnabled ? "Enabled — a code is required at sign-in." : "Off — enable for an extra layer."}</p>
          </div>
          <button
            type="button"
            className={user.twoFactorEnabled ? "mailos-btn-ghost" : "mailos-btn-accent"}
            disabled={toggle2FA.isPending}
            onClick={() => toggle2FA.mutate({ enabled: !user.twoFactorEnabled })}
            style={{ fontSize: 13, padding: "8px 16px" }}
          >
            {getTwoFactorButtonLabel(toggle2FA.isPending, user.twoFactorEnabled)}
          </button>
        </div>
      </section>

      {/* Snippets & Templates */}
      <SnippetsManager />

      {/* Public Booking Link */}
      <BookingLinkSettings />

      {/* Plain-English Auto-Triage Rules */}
      <MailRulesManager />

      {/* Multi-Day Playbooks */}
      <PlaybooksManager />

      {/* Session */}
      <section className="mailos-set-section">
        <h2>Session</h2>
        <p>Signed in as {user.email}.</p>
        <div className="mailos-set-row">
          <span className="mailos-set-row-icon">
            <User size={17} />
          </span>
          <div className="mailos-set-row-meta">
            <h4>Sign out</h4>
            <p>End your session on this device.</p>
          </div>
          <button
            type="button"
            className="mailos-btn-ghost"
            onClick={() => logout.mutate({})}
            disabled={logout.isPending}
            style={{ fontSize: 13, padding: "8px 16px" }}
          >
            <LogOut size={14} />
            {logout.isPending ? "Signing out…" : "Sign out"}
          </button>
        </div>

        <p style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12, color: "var(--mailos-dim)", marginTop: 14 }}>
          <CheckCircle2 size={13} color="#34d399" />
          Your mail stays in your Postgres + Google account.
        </p>
      </section>
    </div>
  );
}
