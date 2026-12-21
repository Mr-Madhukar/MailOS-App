import { describe, expect, it } from "vitest";
import {
  extractSafeUnsubscribeLinkFromHtml,
  isPrivateOrReservedIp,
  isSafePublicHttpsUrl,
  parseListUnsubscribeHeaders,
  sanitizeMailtoUnsubscribe,
} from "./unsubscribe";

describe("unsubscribe header parsing and SSRF guards", () => {
  it("parses RFC 8058 one-click List-Unsubscribe headers", () => {
    const info = parseListUnsubscribeHeaders(
      "<mailto:unsub@news.example.com>, <https://news.example.com/unsub?t=123>",
      "List-Unsubscribe=One-Click",
    );
    expect(info).toEqual({
      url: "https://news.example.com/unsub?t=123",
      mailto: "unsub@news.example.com",
      oneClickPost: true,
      source: "header",
    });
  });

  it("blocks http, credentials, localhost, and private/metadata IPs", () => {
    expect(isSafePublicHttpsUrl("http://news.example.com/unsub")).toBeUndefined();
    expect(isSafePublicHttpsUrl("javascript:alert(1)")).toBeUndefined();
    expect(isSafePublicHttpsUrl("https://user:pass@example.com/unsub")).toBeUndefined();
    expect(isSafePublicHttpsUrl("https://localhost/unsub")).toBeUndefined();
    expect(isSafePublicHttpsUrl("https://127.0.0.1/unsub")).toBeUndefined();
    expect(isSafePublicHttpsUrl("https://169.254.169.254/latest/meta-data/")).toBeUndefined();
    expect(isSafePublicHttpsUrl("https://10.0.0.5/unsub")).toBeUndefined();
    expect(isSafePublicHttpsUrl("https://192.168.1.1/unsub")).toBeUndefined();
    expect(isSafePublicHttpsUrl("https://[::1]/unsub")).toBeUndefined();
  });

  it("detects private, loopback, and IPv4-mapped IPv6 addresses", () => {
    expect(isPrivateOrReservedIp("127.0.0.1")).toBe(true);
    expect(isPrivateOrReservedIp("172.20.1.4")).toBe(true);
    expect(isPrivateOrReservedIp("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateOrReservedIp("fe80::1")).toBe(true);
    expect(isPrivateOrReservedIp("93.184.216.34")).toBe(false);
  });

  it("sanitizes mailto and strips CRLF", () => {
    expect(sanitizeMailtoUnsubscribe("mailto:list@example.com?subject=bye")).toBe("list@example.com");
    expect(sanitizeMailtoUnsubscribe("mailto:bad\r\naddress")).toBeUndefined();
    expect(sanitizeMailtoUnsubscribe("https://example.com")).toBeUndefined();
  });

  it("extracts only safe HTTPS unsubscribe links from HTML fallback", () => {
    expect(
      extractSafeUnsubscribeLinkFromHtml('<a href="http://evil.com/unsubscribe">Unsub</a>'),
    ).toBeUndefined();
    expect(
      extractSafeUnsubscribeLinkFromHtml('<a href="https://news.example.com/unsubscribe/abc">Unsub</a>'),
    ).toEqual({
      url: "https://news.example.com/unsubscribe/abc",
      oneClickPost: false,
      source: "html",
    });
  });
});
