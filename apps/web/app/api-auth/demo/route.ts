export const dynamic = "force-dynamic";

import http from "node:http";
import https from "node:https";
import { type NextRequest, NextResponse } from "next/server";

import { sanitizeRedirectPath } from "@repo/services/auth/safe-redirect";
import { applyProxiedCookies, isHttpsRequest } from "~/lib/proxied-set-cookie";

function getApiBase() {
  const url = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:8000";
  return url.trim().replace(/\/$/, "");
}

function demoErrorRedirect(request: NextRequest, message: string) {
  const signInUrl = new URL("/sign-in", request.url);
  signInUrl.searchParams.set("error", message);
  return NextResponse.redirect(signInUrl);
}

interface UpstreamResult {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

function postJson(urlStr: string, timeoutMs = 30000): Promise<UpstreamResult> {
  return new Promise((resolve, reject) => {
    const url = new URL(urlStr);
    const client = url.protocol === "https:" ? https : http;
    const req = client.request(
      url,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": "2",
        },
        timeout: timeoutMs,
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => {
          data += chunk;
        });
        res.on("end", () => {
          resolve({
            status: res.statusCode ?? 500,
            headers: res.headers,
            body: data,
          });
        });
      },
    );

    req.on("error", (err) => reject(err));
    req.on("timeout", () => {
      req.destroy();
      reject(new Error(`HTTP request to ${urlStr} timed out after ${timeoutMs}ms`));
    });
    req.write("{}");
    req.end();
  });
}

function handleDemoUpstreamError(
  upstreamRes: UpstreamResult,
  request: NextRequest,
): NextResponse | null {
  if (upstreamRes.status >= 200 && upstreamRes.status < 300) {
    return null;
  }
  if (upstreamRes.status >= 500) {
    return demoErrorRedirect(
      request,
      `Demo login unavailable — API 500 error: ${upstreamRes.body ?? "unknown"}`,
    );
  }
  if (upstreamRes.status === 403) {
    return demoErrorRedirect(
      request,
      "Demo login disabled on API. Set DEMO_LOGIN_ENABLED=true on mailos-api and redeploy.",
    );
  }
  return demoErrorRedirect(
    request,
    `Demo login failed (HTTP ${upstreamRes.status}). Verify demo account exists on API backend.`,
  );
}

function escapeHtmlAttribute(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export async function GET(request: NextRequest) {
  if (process.env.DEMO_LOGIN_ENABLED !== "true") {
    return demoErrorRedirect(request, "Demo login is not enabled.");
  }

  const nextPath = sanitizeRedirectPath(request.nextUrl.searchParams.get("next"));
  const safeAttrPath = escapeHtmlAttribute(nextPath);

  try {
    const apiBase = getApiBase();
    const upstreamRes = await postJson(`${apiBase}/trpc/auth.demoSignIn`, 30000);

    const errorRedirect = handleDemoUpstreamError(upstreamRes, request);
    if (errorRedirect) {
      return errorRedirect;
    }

    const html = `<!DOCTYPE html>
<html>
  <head>
    <meta http-equiv="refresh" content="0;url=${safeAttrPath}" />
  </head>
  <body>
    <script>window.location.href = ${JSON.stringify(nextPath)};</script>
  </body>
</html>`;

    const response = new NextResponse(html, {
      status: 200,
      headers: { "Content-Type": "text/html" },
    });

    applyProxiedCookies(response, upstreamRes.headers, { isHttps: isHttpsRequest(request) });

    return response;
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Network error";
    console.error("[DEMO ROUTE] Demo login fetch failed:", detail);
    return demoErrorRedirect(
      request,
      `Demo login unavailable — cannot reach API (${detail}). Check API_INTERNAL_URL on mailos-web.`,
    );
  }
}
