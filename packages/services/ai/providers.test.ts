import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  executeWithProviderFallback,
  normalizeCustomEndpoint,
  ProviderRequestError,
  resolveProviderChain,
  shouldFailoverStatus,
} from "./providers";
import { registerAiUsageRecorder, type AiUsageEvent } from "./telemetry";

const ENV_KEYS = [
  "AI_PROVIDER_ORDER",
  "OPENAI_API_KEY",
  "OPENAI_MODEL",
  "OPENROUTER_API_KEY",
  "GROQ_API_KEY",
  "GROQ_MODEL",
  "GEMINI_API_KEY",
  "HUGGINGFACE_API_KEY",
  "AI_CUSTOM_BASE_URL",
  "AI_CUSTOM_API_KEY",
  "AI_CUSTOM_MODEL",
  "AI_FAST_MODEL",
  "AI_SMART_MODEL",
] as const;

describe("AI provider router", () => {
  const savedEnv = new Map<string, string | undefined>();
  const recorded: AiUsageEvent[] = [];

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      savedEnv.set(key, process.env[key]);
      delete process.env[key];
    }
    recorded.length = 0;
    registerAiUsageRecorder((event) => {
      recorded.push(event);
    });
  });

  afterEach(() => {
    registerAiUsageRecorder(null);
    for (const key of ENV_KEYS) {
      const value = savedEnv.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it("blocks non-loopback HTTP custom endpoints to prevent SSRF", () => {
    expect(normalizeCustomEndpoint("http://169.254.169.254/latest/meta-data")).toBeNull();
    expect(normalizeCustomEndpoint("http://evil.example.com/v1")).toBeNull();
    expect(normalizeCustomEndpoint("http://127.0.0.1:11434/v1")).toBe(
      "http://127.0.0.1:11434/v1/chat/completions",
    );
    expect(normalizeCustomEndpoint("https://api.example.com/v1/")).toBe(
      "https://api.example.com/v1/chat/completions",
    );
    expect(normalizeCustomEndpoint("https://api.example.com/v1/chat/completions")).toBe(
      "https://api.example.com/v1/chat/completions",
    );
  });

  it("respects AI_PROVIDER_ORDER and per-task model defaults", () => {
    process.env.GROQ_API_KEY = "gsk-test";
    process.env.OPENROUTER_API_KEY = "or-test";
    process.env.HUGGINGFACE_API_KEY = "hf-test";
    process.env.AI_PROVIDER_ORDER = "groq,huggingface,openrouter";

    const fastChain = resolveProviderChain("fast");
    expect(fastChain.map((t) => t.provider)).toEqual(["groq", "huggingface", "openrouter"]);
    expect(fastChain[0]?.model).toBe("llama-3.1-8b-instant");
    expect(fastChain[1]?.endpoint).toBe("https://router.huggingface.co/v1/chat/completions");

    const smartChain = resolveProviderChain("smart");
    expect(smartChain[0]?.model).toBe("llama-3.3-70b-versatile");
  });

  it("fails over on 429/5xx and records telemetry with usedFallback=true", async () => {
    process.env.GROQ_API_KEY = "gsk-test";
    process.env.OPENAI_API_KEY = "sk-test";
    process.env.AI_PROVIDER_ORDER = "groq,openai";

    const seen: string[] = [];
    const result = await executeWithProviderFallback(
      { task: "fast", feature: "rule_parse", tenantId: "user-1" },
      async (target) => {
        seen.push(target.provider);
        if (target.provider === "groq") {
          throw new ProviderRequestError("Rate limited", 429, shouldFailoverStatus(429));
        }
        return {
          value: "ok-from-openai",
          usage: { promptTokens: 100, completionTokens: 50 },
        };
      },
    );

    expect(result).toBe("ok-from-openai");
    expect(seen).toEqual(["groq", "openai"]);
    expect(recorded).toHaveLength(2);
    expect(recorded[0]).toMatchObject({ provider: "groq", status: "error", usedFallback: false });
    expect(recorded[1]).toMatchObject({
      provider: "openai",
      status: "ok",
      usedFallback: true,
      promptTokens: 100,
      completionTokens: 50,
    });
  });

  it("does not fail over on HTTP 400 bad request", async () => {
    process.env.GROQ_API_KEY = "gsk-test";
    process.env.OPENAI_API_KEY = "sk-test";
    process.env.AI_PROVIDER_ORDER = "groq,openai";

    const seen: string[] = [];
    await expect(
      executeWithProviderFallback({ task: "smart", feature: "test" }, async (target) => {
        seen.push(target.provider);
        throw new ProviderRequestError("Bad payload", 400, shouldFailoverStatus(400));
      }),
    ).rejects.toThrow("Bad payload");
    expect(seen).toEqual(["groq"]);
  });
});
