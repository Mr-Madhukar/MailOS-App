/**
 * Stateful LangGraph orchestrator (opt-in via `AGENT_ENGINE=langgraph` or per-request flag).
 *
 * Graph flow:
 *   START -> router -> (rag_qa? rag_context : specialist) -> specialist -> critic
 *   critic -> (failed && retryCount < 1 ? specialist : END)
 *
 * Strictly DRY: reuses `runAgentChatStream`, `hybridSearchEmailChunks`, and
 * `analyzeOutboundRiskDeterministic` instead of duplicating tools or guardrails.
 */
import { END, START, StateGraph } from "@langchain/langgraph";
import type { AgentChatResult, AgentHistoryMessage } from "../agent";
import type { AgentFocus } from "../agent-focus";
import { runAgentChatStream } from "../agent-stream";
import type { AgentToolMemoryEntry } from "../agent-tool-memory";
import { analyzeOutboundRiskDeterministic } from "../pre-send-guard-core";
import { hybridSearchEmailChunks } from "../rag";
import {
  MailosAgentState,
  type AgentCritique,
  type AgentIntent,
  type AgentTraceStep,
  type MailosAgentStateType,
} from "./state";

export type { AgentTraceStep, AgentIntent } from "./state";

export function classifyAgentIntent(message: string): AgentIntent {
  const lower = message.toLowerCase();
  if (
    /\b(who|when|which|what did|discount|invoice|contract|pricing|offered|mentioned|last month|last quarter|find emails about)\b/.test(
      lower,
    )
  ) {
    return "rag_qa";
  }
  if (/\b(calendar|meeting|invite|schedule|slot|reschedule|block\s+\d+|free time)\b/.test(lower)) {
    return "calendar";
  }
  if (/\b(draft|reply|write an email|follow[- ]up|send email|queue email)\b/.test(lower)) {
    return "draft_email";
  }
  return "inbox_ops";
}

export function evaluateDraftCritique(reply: string): AgentCritique {
  const check = analyzeOutboundRiskDeterministic({
    subject: "draft-check",
    body: reply,
    attachmentCount: 1, // avoid false positives when merely referencing attachments in prose
  });
  const secretHit = check.warnings.find((w) => w.code === "secret_leak");
  if (secretHit) {
    return {
      passed: false,
      reason: `${secretHit.title}: redact sensitive tokens/keys before returning.`,
    };
  }
  return { passed: true };
}

export type LangGraphRunnerDeps = {
  onToolCall?: (toolName: string) => void;
  onTokenDelta?: (delta: string) => void;
  onTrace?: (step: AgentTraceStep) => void;
  signal?: AbortSignal;
  /** Test seam so unit tests verify conditional retry loops offline. */
  specialistOverride?: (state: MailosAgentStateType) => Promise<AgentChatResult>;
  ragOverride?: (tenantId: string, query: string) => Promise<string>;
};

export function buildMailosAgentGraph(deps: LangGraphRunnerDeps = {}) {
  const emitTrace = (step: AgentTraceStep): AgentTraceStep[] => {
    deps.onTrace?.(step);
    return [step];
  };

  const routerNode = (state: MailosAgentStateType) => {
    const start = Date.now();
    const intent = classifyAgentIntent(state.message);
    return {
      intent,
      trace: emitTrace({
        node: "router",
        label: `Classified intent: ${intent}`,
        status: "ok",
        ms: Date.now() - start,
      }),
    };
  };

  const ragContextNode = async (state: MailosAgentStateType) => {
    const start = Date.now();
    try {
      let context = "";
      if (deps.ragOverride) {
        context = await deps.ragOverride(state.tenantId, state.message);
      } else {
        const { hits } = await hybridSearchEmailChunks(state.tenantId, state.message, { limit: 4 });
        if (hits.length > 0) {
          context = hits
            .map(
              (h) =>
                `[thread:${h.threadId}] ${h.subject ?? "(no subject)"}: ${h.contentText.slice(0, 320)}`,
            )
            .join("\n");
        }
      }
      return {
        ragContext: context,
        trace: emitTrace({
          node: "rag_context",
          label: context ? "Retrieved semantic context" : "No indexed RAG hits",
          status: context ? "ok" : "skipped",
          ms: Date.now() - start,
        }),
      };
    } catch {
      return {
        ragContext: "",
        trace: emitTrace({
          node: "rag_context",
          label: "RAG context skipped",
          status: "skipped",
          ms: Date.now() - start,
        }),
      };
    }
  };

  const specialistNode = async (state: MailosAgentStateType) => {
    const start = Date.now();
    const isRetry = state.retryCount > 0 || !state.critique.passed;
    const enrichedMessage = [
      state.message,
      state.ragContext ? `\n\n[Relevant indexed context]\n${state.ragContext}` : "",
      !state.critique.passed && state.critique.reason
        ? `\n\n[Critic feedback — revise safely]\n${state.critique.reason}`
        : "",
    ].join("");

    const res: AgentChatResult = deps.specialistOverride
      ? await deps.specialistOverride(state)
      : await runAgentChatStream(
          state.tenantId,
          {
            message: enrichedMessage,
            history: state.history,
            userEmail: state.userEmail,
            focus: state.focus,
            toolMemory: state.toolMemory,
          },
          (toolName) => deps.onToolCall?.(toolName),
          (delta) => deps.onTokenDelta?.(delta),
          { signal: deps.signal },
        );

    return {
      reply: res.reply,
      actions: res.actions,
      focusCleared: res.focusCleared ?? false,
      effectiveFocus: res.effectiveFocus,
      toolMemory: res.toolMemory ?? state.toolMemory,
      newToolMemoryEntries: res.newToolMemoryEntries ?? [],
      retryCount: isRetry ? state.retryCount + 1 : state.retryCount,
      trace: emitTrace({
        node: "specialist",
        label: isRetry ? "Revised response after critic" : `Executed ${state.intent} specialist`,
        status: isRetry ? "retry" : "ok",
        ms: Date.now() - start,
      }),
    };
  };

  const criticNode = (state: MailosAgentStateType) => {
    const start = Date.now();
    const critique = evaluateDraftCritique(state.reply);
    return {
      critique,
      trace: emitTrace({
        node: "critic",
        label: critique.passed ? "Safety & policy check passed" : "Flagged issue — revising",
        status: critique.passed ? "ok" : "retry",
        ms: Date.now() - start,
      }),
    };
  };

  return new StateGraph(MailosAgentState)
    .addNode("router", routerNode)
    .addNode("rag_context", ragContextNode)
    .addNode("specialist", specialistNode)
    .addNode("critic", criticNode)
    .addEdge(START, "router")
    .addConditionalEdges("router", (state) =>
      state.intent === "rag_qa" ? "rag_context" : "specialist",
    )
    .addEdge("rag_context", "specialist")
    .addEdge("specialist", "critic")
    .addConditionalEdges("critic", (state) =>
      !state.critique.passed && state.retryCount < 1 ? "specialist" : END,
    )
    .compile();
}

export async function runAgentWithLangGraph(
  tenantId: string,
  input: {
    message: string;
    history?: AgentHistoryMessage[];
    userEmail?: string;
    focus?: AgentFocus;
    toolMemory?: AgentToolMemoryEntry[];
  },
  callbacks: {
    onToolCall: (toolName: string) => void;
    onTokenDelta?: (delta: string) => void;
    onTrace?: (step: AgentTraceStep) => void;
    signal?: AbortSignal;
  },
): Promise<AgentChatResult & { trace: AgentTraceStep[] }> {
  const graph = buildMailosAgentGraph({
    onToolCall: callbacks.onToolCall,
    onTokenDelta: callbacks.onTokenDelta,
    onTrace: callbacks.onTrace,
    signal: callbacks.signal,
  });

  const finalState = await graph.invoke({
    tenantId,
    userEmail: input.userEmail,
    message: input.message,
    history: input.history ?? [],
    focus: input.focus,
    toolMemory: input.toolMemory ?? [],
    intent: "inbox_ops",
    ragContext: "",
    reply: "",
    actions: [],
    focusCleared: false,
    effectiveFocus: input.focus,
    newToolMemoryEntries: [],
    critique: { passed: true },
    retryCount: 0,
    trace: [],
  });

  return {
    reply: finalState.reply,
    actions: finalState.actions,
    focusCleared: finalState.focusCleared,
    effectiveFocus: finalState.effectiveFocus,
    toolMemory: finalState.toolMemory,
    newToolMemoryEntries: finalState.newToolMemoryEntries,
    trace: finalState.trace,
  };
}
