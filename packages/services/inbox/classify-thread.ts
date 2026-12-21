/**
 * Deterministic zero-LLM Split Inbox bundle classifier.
 * Runs synchronously in <1ms per thread using metadata, headers, and sender domain.
 */

export const THREAD_CATEGORIES = [
  "primary",
  "vip",
  "team",
  "finance",
  "newsletters",
  "updates",
] as const;

export type ThreadCategory = (typeof THREAD_CATEGORIES)[number];

export const THREAD_CATEGORY_LABELS: Record<ThreadCategory, string> = {
  primary: "Primary",
  vip: "VIP",
  team: "Team",
  finance: "Finance",
  newsletters: "Newsletters",
  updates: "Updates",
};

const FINANCE_RE =
  /\b(invoice|receipt|payment|billing|payout|refund|subscription|charged|statement|order\s+#?\d+|wire\s+transfer|tax|payroll)\b/i;
const FINANCE_DOMAINS = /(stripe|paypal|razorpay|square|quickbooks|xero|ramp|brex|mercury|wise|paddle|lemonsqueezy)\./i;

const NEWSLETTER_RE =
  /\b(newsletter|digest|weekly\s+roundup|daily\s+briefing|issue\s+#?\d+|substack|unsubscribe|view\s+in\s+browser)\b/i;
const NEWSLETTER_DOMAINS = /(substack|beehiiv|mailchimp|convertkit|buttondown|revue|medium|ghost)\./i;

const UPDATES_RE =
  /\b(notification|alert|security\s+code|verification\s+code|otp|password\s+reset|sign[- ]?in|pull\s+request|deployment|ci\s+passed|build\s+failed|shipping|delivered|tracking|noreply|no-reply)\b/i;
const NOREPLY_PREFIX_RE = /^(no[-_.]?reply|noreply|notifications?|alerts?|updates?|automated|mailer-daemon|donotreply)@/i;

const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "yahoo.com",
  "icloud.com",
  "me.com",
  "proton.me",
  "protonmail.com",
]);

function extractDomain(email?: string): string {
  if (!email) return "";
  const at = email.lastIndexOf("@");
  if (at === -1) return "";
  return email.slice(at + 1).trim().toLowerCase().replace(/>$/, "");
}

export type ClassifyThreadInput = {
  from?: string;
  fromName?: string;
  subject?: string;
  snippet?: string;
  labelIds?: string[];
  hasUnsubscribe?: boolean;
};

export type ClassifyThreadOptions = {
  userEmail?: string;
  vipEmails?: ReadonlySet<string>;
};

export function classifyThread(
  input: ClassifyThreadInput,
  opts: ClassifyThreadOptions = {},
): ThreadCategory {
  const fromEmail = (input.from ?? "").trim().toLowerCase();
  const subject = input.subject ?? "";
  const snippet = input.snippet ?? "";
  const combined = `${subject} ${snippet}`;
  const labels = input.labelIds ?? [];
  const fromDomain = extractDomain(fromEmail);
  const userDomain = extractDomain(opts.userEmail);

  // 1. Explicit VIP list or starred/important non-automated threads
  if (opts.vipEmails?.has(fromEmail)) return "vip";

  // 2. Finance / receipts / billing
  if (FINANCE_DOMAINS.test(fromDomain) || FINANCE_RE.test(subject) || (FINANCE_RE.test(combined) && /\$\d|₹\d|€\d|£\d|usd|inr/i.test(combined))) {
    return "finance";
  }

  // 3. Newsletters (RFC List-Unsubscribe header is the strongest signal)
  if (input.hasUnsubscribe || NEWSLETTER_DOMAINS.test(fromDomain) || NEWSLETTER_RE.test(combined)) {
    return "newsletters";
  }

  // 4. Team (same non-consumer domain as the user)
  if (userDomain && !FREE_EMAIL_DOMAINS.has(userDomain) && fromDomain === userDomain) {
    return "team";
  }

  // 5. Automated notifications / updates
  if (NOREPLY_PREFIX_RE.test(fromEmail) || UPDATES_RE.test(combined)) {
    return "updates";
  }

  // 6. Gmail starred/important personal emails default to VIP if not automated
  if (labels.includes("STARRED") || labels.includes("IMPORTANT")) {
    return "vip";
  }

  return "primary";
}
