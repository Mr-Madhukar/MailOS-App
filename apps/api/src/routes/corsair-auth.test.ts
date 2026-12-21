import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockResolveSession, mockGetGmailConnectUrl } = vi.hoisted(() => ({
  mockResolveSession: vi.fn(),
  mockGetGmailConnectUrl: vi.fn(),
}));

vi.mock("@repo/services/auth", () => ({
  default: class {
    resolveSession = mockResolveSession;
  },
}));

vi.mock("../corsair", () => ({
  isCorsairConfigured: () => true,
}));

vi.mock("../services/inbox", () => ({
  CorsairInboxService: class {
    isConfigured = () => true;
    getGmailConnectUrl = mockGetGmailConnectUrl;
    completeGmailOAuth = vi.fn();
    registerGmailWatch = vi.fn().mockResolvedValue(undefined);
  },
  invalidateConnectionCache: vi.fn(),
}));

vi.mock("../services/calendar", () => ({
  CorsairCalendarService: class {
    isConfigured = () => true;
    getCalendarConnectUrl = vi.fn();
    completeCalendarOAuth = vi.fn();
    registerWebhook = vi.fn().mockResolvedValue(undefined);
  },
}));

vi.mock("../services/corsair-backfill", () => ({
  backfillCorsairTenant: vi.fn().mockResolvedValue(undefined),
}));

import { corsairAuthRouter } from "./corsair-auth";

describe("corsairAuthRouter OAuth cookie lifetime", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sets mailos_gmail_oauth Max-Age to 15 minutes (900s)", async () => {
    mockResolveSession.mockResolvedValueOnce({ id: "user-1" });
    mockGetGmailConnectUrl.mockResolvedValueOnce({
      url: "https://accounts.google.com/o/oauth2/v2/auth?state=abc",
    });

    const app = express();
    app.use("/auth/corsair", corsairAuthRouter);

    const res = await request(app).get("/auth/corsair/gmail?state=/inbox");

    expect(res.status).toBe(302);
    const rawSetCookie = res.headers["set-cookie"];
    const cookies = Array.isArray(rawSetCookie)
      ? rawSetCookie
      : rawSetCookie
        ? [rawSetCookie]
        : [];
    const oauthCookie = cookies.find((c) => c.startsWith("mailos_gmail_oauth="));
    expect(oauthCookie).toBeTruthy();
    expect(oauthCookie).toContain("Max-Age=900");
  });
});
