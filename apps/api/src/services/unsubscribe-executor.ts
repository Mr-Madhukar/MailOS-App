/**
 * SSRF-safe RFC 8058 one-click unsubscribe POST executor.
 * Validates URL scheme, blocks private/loopback/metadata hosts AND checks DNS resolution
 * before sending the request so DNS rebinding cannot reach internal networks.
 */
import dns from "node:dns/promises";
import { logger } from "@repo/logger";
import {
  isPrivateOrReservedIp,
  isSafePublicHttpsUrl,
} from "@repo/services/inbox/unsubscribe";

export type OneClickUnsubscribeResult =
  | { ok: true; status: number }
  | { ok: false; reason: string };

export async function executeOneClickUnsubscribe(
  rawUrl: string,
): Promise<OneClickUnsubscribeResult> {
  const safeUrl = isSafePublicHttpsUrl(rawUrl);
  if (!safeUrl) {
    return { ok: false, reason: "Unsubscribe URL is not a valid public HTTPS endpoint." };
  }

  const parsed = new URL(safeUrl);
  const hostname = parsed.hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");

  try {
    const addresses = await dns.lookup(hostname, { all: true });
    if (addresses.length === 0) {
      return { ok: false, reason: "Could not resolve unsubscribe host." };
    }
    for (const entry of addresses) {
      if (isPrivateOrReservedIp(entry.address)) {
        logger.warn("unsubscribe.ssrf_blocked", { hostname, address: entry.address });
        return { ok: false, reason: "Unsubscribe target resolved to a blocked address." };
      }
    }
  } catch {
    return { ok: false, reason: "Could not resolve unsubscribe host." };
  }

  try {
    const response = await fetch(safeUrl, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "MailOS/1.0 (+https://mailos.mrmadhukar.in)",
      },
      body: "List-Unsubscribe=One-Click",
      signal: AbortSignal.timeout(5_000),
    });

    if (response.status >= 200 && response.status < 400) {
      return { ok: true, status: response.status };
    }
    return { ok: false, reason: `Unsubscribe endpoint returned HTTP ${response.status}.` };
  } catch (error) {
    logger.warn("unsubscribe.post_failed", {
      hostname,
      message: error instanceof Error ? error.message : String(error),
    });
    return { ok: false, reason: "Network request to unsubscribe endpoint failed." };
  }
}
