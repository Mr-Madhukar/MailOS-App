import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockResolveMcpUserId, mockFindByToken } = vi.hoisted(() => ({
  mockResolveMcpUserId: vi.fn(),
  mockFindByToken: vi.fn(),
}));

vi.mock("../corsair", () => ({
  isCorsairConfigured: () => true,
  getCorsair: () => ({
    permissions: {
      find_by_token: mockFindByToken,
    },
  }),
  getCorsairPool: () => ({
    query: vi.fn(),
  }),
}));

vi.mock("../mcp-auth", () => ({
  resolveMcpUserId: mockResolveMcpUserId,
}));

import { corsairPermissionsRouter } from "./corsair-permissions";

function buildApp() {
  const app = express();
  app.use("/corsair/permissions", corsairPermissionsRouter);
  return app;
}

describe("corsairPermissionsRouter GET /:token", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthenticated GET requests with 401", async () => {
    mockResolveMcpUserId.mockResolvedValueOnce(null);

    const res = await request(buildApp()).get("/corsair/permissions/abc123");

    expect(res.status).toBe(401);
    expect(mockFindByToken).not.toHaveBeenCalled();
  });

  it("rejects GET requests for a different tenant with 403", async () => {
    mockResolveMcpUserId.mockResolvedValueOnce("user-1");
    mockFindByToken.mockResolvedValueOnce({
      token: "abc123",
      plugin: "gmail",
      endpoint: "threads.delete",
      status: "pending",
      tenant_id: "user-2",
      expires_at: "2026-12-20T00:00:00.000Z",
      args: JSON.stringify({ id: "thread-1" }),
    });

    const res = await request(buildApp()).get("/corsair/permissions/abc123");

    expect(res.status).toBe(403);
  });

  it("returns permission details for the owning tenant", async () => {
    mockResolveMcpUserId.mockResolvedValueOnce("user-1");
    mockFindByToken.mockResolvedValueOnce({
      token: "abc123",
      plugin: "gmail",
      endpoint: "threads.delete",
      status: "pending",
      tenant_id: "user-1",
      expires_at: "2026-12-20T00:00:00.000Z",
      args: JSON.stringify({ id: "thread-1" }),
    });

    const res = await request(buildApp()).get("/corsair/permissions/abc123");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      token: "abc123",
      plugin: "gmail",
      endpoint: "threads.delete",
      status: "pending",
      tenantId: "user-1",
      expiresAt: "2026-12-20T00:00:00.000Z",
      args: { id: "thread-1" },
    });
  });
});
