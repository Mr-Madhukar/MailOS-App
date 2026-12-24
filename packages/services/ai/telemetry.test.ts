import { afterEach, describe, expect, it } from "vitest";
import { estimateAiCostUsd, recordAiUsage, registerAiUsageRecorder } from "./telemetry";

describe("AI telemetry", () => {
  afterEach(() => {
    registerAiUsageRecorder(null);
  });

  it("estimates USD cost for known models and returns null for unknown models", () => {
    expect(estimateAiCostUsd("gpt-4o-mini", 1_000_000, 1_000_000)).toBe(0.75);
    expect(estimateAiCostUsd("openai/gpt-4o-mini", 0, 0)).toBe(0);
    expect(estimateAiCostUsd("custom/my-local-model", 500, 200)).toBeNull();
  });

  it("swallows synchronous and asynchronous recorder failures safely", () => {
    registerAiUsageRecorder(() => {
      throw new Error("boom sync");
    });
    expect(() =>
      recordAiUsage({
        feature: "test",
        provider: "openai",
        model: "gpt-4o-mini",
        taskTier: "fast",
        promptTokens: 10,
        completionTokens: 5,
        latencyMs: 120,
        usedFallback: false,
        status: "ok",
      }),
    ).not.toThrow();

    registerAiUsageRecorder(async () => {
      throw new Error("boom async");
    });
    expect(() =>
      recordAiUsage({
        feature: "test",
        provider: "openai",
        model: "gpt-4o-mini",
        taskTier: "fast",
        promptTokens: 10,
        completionTokens: 5,
        latencyMs: 120,
        usedFallback: false,
        status: "ok",
      }),
    ).not.toThrow();
  });
});
