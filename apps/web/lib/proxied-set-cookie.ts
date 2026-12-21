import type { NextRequest, NextResponse } from "next/server";

export type CookieSameSite = "lax" | "strict" | "none";
type NodeHeaderMap = Record<string, string | string[] | undefined>;
export type UpstreamHeaders = Headers | NodeHeaderMap;

type CookieAttributeState = {
  httpOnly: boolean;
  path: string;
  secure?: boolean;
  sameSite?: CookieSameSite;
  maxAge?: number;
  expires?: Date;
};

export type ProxiedCookie = {
  name: string;
  value: string;
  httpOnly: boolean;
  path: string;
  secure?: boolean;
  sameSite: CookieSameSite;
  maxAge?: number;
  expires?: Date;
};

/** Determine whether the incoming client request arrived over HTTPS. */
export function isHttpsRequest(request: NextRequest): boolean {
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (forwardedProto) {
    return forwardedProto === "https";
  }
  return request.nextUrl.protocol === "https:";
}

/** Strip Domain= from upstream Set-Cookie so cookies bind to the web app host (Vercel). */
export function sanitizeProxiedSetCookie(setCookie: string): string {
  return setCookie
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !/^domain=/i.test(part))
    .join("; ");
}

/** Split comma-joined Set-Cookie headers without breaking Expires date commas. */
function splitCombinedSetCookie(raw: string): string[] {
  return raw
    .split(/,\s*(?=[!#$%&'*+\-.^_`|~0-9A-Za-z]+=)/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function extractSetCookieHeaders(upstream: UpstreamHeaders): string[] {
  if (upstream && "getSetCookie" in upstream && typeof upstream.getSetCookie === "function") {
    const setCookies = upstream.getSetCookie();
    if (setCookies.length > 0) return setCookies;
  }

  if (upstream && "get" in upstream && typeof upstream.get === "function") {
    const single = (upstream as Headers).get("set-cookie");
    return single ? splitCombinedSetCookie(single) : [];
  }

  const nodeCookies = (upstream as NodeHeaderMap)?.["set-cookie"];
  if (Array.isArray(nodeCookies)) {
    return nodeCookies;
  }
  if (typeof nodeCookies === "string") {
    return splitCombinedSetCookie(nodeCookies);
  }
  return [];
}

function applyCookieAttribute(part: string, state: CookieAttributeState) {
  if (/^httponly$/i.test(part)) {
    state.httpOnly = true;
  } else if (/^secure$/i.test(part)) {
    state.secure = true;
  } else if (/^path=/i.test(part)) {
    state.path = part.substring(5).trim() || "/";
  } else if (/^max-age=/i.test(part)) {
    const parsed = Number.parseInt(part.substring(8).trim(), 10);
    if (!Number.isNaN(parsed)) state.maxAge = parsed;
  } else if (/^expires=/i.test(part)) {
    const parsed = new Date(part.substring(8).trim());
    if (!Number.isNaN(parsed.getTime())) state.expires = parsed;
  } else if (/^samesite=/i.test(part)) {
    const val = part.substring(9).trim().toLowerCase();
    if (val === "lax" || val === "strict" || val === "none") {
      state.sameSite = val;
    }
  }
}

export function parseProxiedSetCookie(
  headerStr: string,
  opts?: { isHttps?: boolean },
): ProxiedCookie | null {
  const parts = headerStr.split(";").map((p) => p.trim());
  const firstPart = parts[0];
  if (!firstPart) return null;

  const eqIdx = firstPart.indexOf("=");
  if (eqIdx === -1) return null;

  const name = firstPart.substring(0, eqIdx).trim();
  const value = firstPart.substring(eqIdx + 1).trim();
  if (!name) return null;

  const state: CookieAttributeState = {
    httpOnly: false,
    path: "/",
  };

  for (const part of parts.slice(1)) {
    if (part && !/^domain=/i.test(part)) {
      applyCookieAttribute(part, state);
    }
  }

  let sameSite = state.sameSite ?? "lax";
  let secure = state.secure;

  if (opts?.isHttps === false) {
    // Plain HTTP local dev / Playwright cannot store Secure or SameSite=None cookies.
    secure = false;
    if (sameSite === "none") sameSite = "lax";
  } else if (sameSite === "none") {
    secure = true;
  }

  return {
    name,
    value,
    httpOnly: state.httpOnly,
    path: state.path,
    sameSite,
    ...(secure !== undefined ? { secure } : {}),
    ...(state.maxAge !== undefined ? { maxAge: state.maxAge } : {}),
    ...(state.expires !== undefined ? { expires: state.expires } : {}),
  };
}

export function applyProxiedCookies(
  response: NextResponse,
  upstream: UpstreamHeaders,
  opts?: { isHttps?: boolean },
) {
  for (const headerStr of extractSetCookieHeaders(upstream)) {
    const parsed = parseProxiedSetCookie(headerStr, opts);
    if (parsed) {
      response.cookies.set(parsed);
    }
  }
}

export function appendProxiedSetCookies(response: Headers, upstream: UpstreamHeaders) {
  for (const setCookie of extractSetCookieHeaders(upstream)) {
    response.append("set-cookie", sanitizeProxiedSetCookie(setCookie));
  }
}
