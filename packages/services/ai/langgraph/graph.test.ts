import { describe, expect, it } from "vitest";
import { buildMailosAgentGraph, classifyAgentIntent } from "./graph";

describe("LangGraph agent orchestrator", () => {
  it("routes requests accurately by intent", () => {
    expect(classifyAgentIntent("Which company offered a pricing discount last quarter?")).toBe("rag_qa");
    expect(classifyAgentIntent("Schedule a 30-min meeting tomorrow at 3pm")).toBe("calendar");
    expect(classifyAgentIntent("Draft a polite follow-up email to Priya")).toBe("draft_email");
    expect(classifyAgentIntent("Archive promotional mail")).toBe("inbox_ops");
  });

  it("retrieves RAG context and completes cleanly with trace steps", async () => {
    const graph = buildMailosAgentGraph({
      ragOverride: async () => "[thread:t1] Meridian offered 15% discount.",
      specialistOverride: async () => ({
        reply: "Meridian offered a 15% discount.",
        actions: [],
      }),
    });

    const out = await graph.invoke({
      tenantId: "u1",
      userEmail: "u@example.com",
      message: "Who offered a discount?",
      history: [],
      focus: undefined,
      toolMemory: [],
      intent: "inbox_ops",
      ragContext: "",
      reply: "",
      actions: [],
      focusCleared: false,
      effectiveFocus: undefined,
      newToolMemoryEntries: [],
      critique: { passed: true },
      retryCount: 0,
      trace: [],
    });

    expect(out.reply).toContain("15%");
    expect(out.trace.map((t) => t.node)).toEqual([
      "router",
      "rag_context",
      "specialist",
      "critic",
    ]);
  });

  it("loops back to specialist at most once when critic catches a secret leak", async () => {
    let calls = 0;
    const graph = buildMailosAgentGraph({
      specialistOverride: async () => {
        calls += 1;
        return {
          reply:
            calls === 1
              ? "Here is your staging key sk-1234567890abcdefghijklmnop"
              : "Please check your secret manager for the staging key.",
          actions: [],
        };
      },
    });

    const out = await graph.invoke({
      tenantId: "u1",
      userEmail: "u@example.com",
      message: "Draft a reply about staging access",
      history: [],
      focus: undefined,
      toolMemory: [],
      intent: "inbox_ops",
      ragContext: "",
      reply: "",
      actions: [],
      focusCleared: false,
      effectiveFocus: undefined,
      newToolMemoryEntries: [],
      critique: { passed: true },
      retryCount: 0,
      trace: [],
    });

    expect(calls).toBe(2);
    expect(out.critique.passed).toBe(true);
    expect(out.reply).not.toContain("sk-1234567890");
    expect(out.trace.some((t) => t.node === "critic" && t.status === "retry")).toBe(true);
  });
});
