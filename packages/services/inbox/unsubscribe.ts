/**
 * Pure RFC 2369 / RFC 8058 List-Unsubscribe parser + strict SSRF / URL validators.
 * Shared across API Gmail parser, server-side unsubscribe executor, and web UI.
 */

export type ThreadUnsubscribeInfo = {
  /** Verified public HTTPS unsubscribe URL (no credentials, no private IPs). */
  url?: string;
  /** Validated mailto address (CRLF-free) when header specifies mailto:. */
  mailto?: string;
  /** True when RFC 8058 `List-Unsubscribe-Post: List-Unsubscribe=One-Click` is declared. */
  oneClickPost: boolean;
  source: "header" | "html";
};

const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const BLOCKED_HOSTNAMES = new Set(["localhost", "localhost.localdomain", "metadata.google.internal"]);
const BLOCKED_SUFFIXES = [".local", ".internal", ".localhost", ".home.arpa"];

function parseIpv4Octets(host: string): number[] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : Number.NaN));
  if (nums.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return null;
  return nums;
}

/** Reject loopback, private RFC1918, link-local, CGNAT, multicast, and metadata IP addresses. */
export function isPrivateOrReservedIp(rawAddress: string): boolean {
  const addr = rawAddress.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!addr) return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  const mappedPrefix = "::ffff:";
  if (addr.startsWith(mappedPrefix)) {
    const tail = addr.slice(mappedPrefix.length);
    const octets = parseIpv4Octets(tail);
    if (octets) return isPrivateIpv4(octets);
  }

  const ipv4 = parseIpv4Octets(addr);
  if (ipv4) return isPrivateIpv4(ipv4);

  // IPv6 loopback, unspecified, ULA (fc00::/7), link-local (fe80::/10), multicast (ff00::/8)
  if (addr === "::1" || addr === "::" || addr === "0:0:0:0:0:0:0:1") return true;
  if (/^(fc|fd|fe8|fe9|fea|feb|ff)/i.test(addr)) return true;

  return false;
}

function isPrivateIpv4(octets: number[]): boolean {
  const [a = 0, b = 0] = octets;
  if (a === 0 || a === 10 || a === 127) return true; // current net, RFC1918, loopback
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

/** Validate that a URL is safe HTTPS pointing at a public host (no credentials, no private IP literal). */
export function isSafePublicHttpsUrl(rawUrl: string | undefined): string | undefined {
  if (!rawUrl) return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || /[\r\n\0]/.test(trimmed)) return undefined;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return undefined;
  }

  if (parsed.protocol !== "https:") return undefined;
  if (parsed.username || parsed.password) return undefined;

  const hostname = parsed.hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!hostname) return undefined;
  if (BLOCKED_HOSTNAMES.has(hostname)) return undefined;
  if (BLOCKED_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) return undefined;

  // Reject numeric/IP literal hosts that fall in private/reserved space.
  if (/^[\d.:a-f]+$/i.test(hostname) && (hostname.includes(":") || /^\d+\.\d+\.\d+\.\d+$/.test(hostname))) {
    if (isPrivateOrReservedIp(hostname)) return undefined;
  }

  return parsed.toString();
}

export function sanitizeMailtoUnsubscribe(rawMailto: string | undefined): string | undefined {
  if (!rawMailto) return undefined;
  const cleaned = rawMailto.replace(/[\r\n\0]/g, "").trim();
  if (!/^mailto:/i.test(cleaned)) return undefined;
  const withoutScheme = cleaned.slice(7);
  const address = (withoutScheme.split("?")[0] ?? "").trim();
  if (!EMAIL_RE.test(address)) return undefined;
  return address;
}

/** Parse RFC 2369 `List-Unsubscribe` and RFC 8058 `List-Unsubscribe-Post` headers safely. */
export function parseListUnsubscribeHeaders(
  listUnsubscribe?: string,
  listUnsubscribePost?: string,
): ThreadUnsubscribeInfo | undefined {
  if (!listUnsubscribe?.trim()) return undefined;

  const bracketMatches = [...listUnsubscribe.matchAll(/<([^<>]+)>/g)].map((m) => m[1]?.trim() ?? "");
  const candidates =
    bracketMatches.length > 0
      ? bracketMatches
      : listUnsubscribe.split(",").map((part) => part.trim());

  let url: string | undefined;
  let mailto: string | undefined;

  for (const candidate of candidates) {
    if (!url && /^https:/i.test(candidate)) {
      url = isSafePublicHttpsUrl(candidate);
    } else if (!mailto && /^mailto:/i.test(candidate)) {
      mailto = sanitizeMailtoUnsubscribe(candidate);
    }
  }

  if (!url && !mailto) return undefined;

  const oneClickPost =
    Boolean(url) &&
    Boolean(listUnsubscribePost && /list-unsubscribe\s*=\s*one-click/i.test(listUnsubscribePost));

  return {
    ...(url ? { url } : {}),
    ...(mailto ? { mailto } : {}),
    oneClickPost,
    source: "header",
  };
}

/** Fallback HTML extraction — strictly filtered to public HTTPS URLs only. */
export function extractSafeUnsubscribeLinkFromHtml(html: string | undefined): ThreadUnsubscribeInfo | undefined {
  if (!html) return undefined;
  const pattern = /href=["'](https:\/\/[^"'<>\s]*(?:unsubscribe|opt[-_]?out)[^"'<>\s]*)["']/i;
  const match = pattern.exec(html);
  const url = isSafePublicHttpsUrl(match?.[1]);
  if (!url) return undefined;
  return { url, oneClickPost: false, source: "html" };
}
