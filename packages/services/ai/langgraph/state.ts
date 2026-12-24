/**
 * Shared typed LangGraph state definition for MailOS Agent Orchestrator.
 * Kept strictly backend-only (never imported from apps/web client code).
 */
import { Annotation } from "@langchain/langgraph";
import type { AgentActionCard, AgentHistoryMessage } from "../agent";
import type { AgentFocus } from "../agent-focus";
import type { AgentToolMemoryEntry } from "../agent-tool-memory";

export type AgentTraceStep = {
  node: string;
  label: string;
  status: "ok" | "retry" | "skipped";
  ms: number;
};

export type AgentIntent = "rag_qa" | "draft_email" | "calendar" | "inbox_ops";

export type AgentCritique = {
  passed: boolean;
  reason?: string;
};

export const MailosAgentState = Annotation.Root({
  tenantId: Annotation<string>,
  userEmail: Annotation<string | undefined>,
  message: Annotation<string>,
  history: Annotation<AgentHistoryMessage[]>,
  focus: Annotation<AgentFocus | undefined>,
  toolMemory: Annotation<AgentToolMemoryEntry[]>,
  intent: Annotation<AgentIntent>,
  ragContext: Annotation<string>,
  reply: Annotation<string>,
  actions: Annotation<AgentActionCard[]>,
  focusCleared: Annotation<boolean>,
  effectiveFocus: Annotation<AgentFocus | undefined>,
  newToolMemoryEntries: Annotation<AgentToolMemoryEntry[]>,
  critique: Annotation<AgentCritique>,
  retryCount: Annotation<number>,
  trace: Annotation<AgentTraceStep[]>({
    reducer: (curr, next) => [...curr, ...next],
    default: () => [],
  }),
});

export type MailosAgentStateType = typeof MailosAgentState.State;
