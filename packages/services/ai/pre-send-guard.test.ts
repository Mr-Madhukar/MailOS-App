import { describe, expect, it } from "vitest";
import { analyzeOutboundRiskDeterministic } from "./pre-send-guard-core";

describe("pre-send outbound risk guardrail", () => {
  it("flags missing attachment mentions when attachmentCount is 0", () => {
    const res = analyzeOutboundRiskDeterministic({
      subject: "Q4 Report",
      body: "Hi Priya, please find attached the updated Q4 report.",
      attachmentCount: 0,
    });
    expect(res.riskLevel).toBe("medium");
    expect(res.warnings.some((w) => w.code === "missing_attachment")).toBe(true);

    const withFile = analyzeOutboundRiskDeterministic({
      subject: "Q4 Report",
      body: "Hi Priya, please find attached the updated Q4 report.",
      attachmentCount: 1,
    });
    expect(withFile.warnings.some((w) => w.code === "missing_attachment")).toBe(false);
  });

  it("flags leaked API keys and private key headers as high risk", () => {
    const res = analyzeOutboundRiskDeterministic({
      subject: "Config",
      body: "Here is the key: sk-1234567890abcdefghijklmnop",
      attachmentCount: 0,
    });
    expect(res.riskLevel).toBe("high");
    expect(res.warnings.some((w) => w.code === "secret_leak")).toBe(true);
  });

  it("flags empty subject and excessive caps/exclamations", () => {
    const res = analyzeOutboundRiskDeterministic({
      subject: "",
      body: "THIS NEEDS IMMEDIATE ACTION RIGHT NOW!!!",
      attachmentCount: 0,
    });
    expect(res.warnings.some((w) => w.code === "empty_subject")).toBe(true);
    expect(res.warnings.some((w) => w.code === "excessive_caps")).toBe(true);
  });

  it("returns low risk with zero warnings for a clean message", () => {
    const res = analyzeOutboundRiskDeterministic({
      subject: "Intro call tomorrow",
      body: "Hi Rahul, looking forward to our chat tomorrow at 2 PM.",
      attachmentCount: 0,
    });
    expect(res.riskLevel).toBe("low");
    expect(res.score).toBe(0);
    expect(res.warnings).toEqual([]);
  });
});
