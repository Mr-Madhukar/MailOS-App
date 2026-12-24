import { ServiceError } from "../errors";

import { fetchOpenAi } from "./openai-fetch";
import {
  executeWithProviderFallback,
  isAnyAiProviderConfigured,
  ProviderRequestError,
  shouldFailoverStatus,
  type AiCallMeta,
  type AiUsageCounts,
} from "./providers";

const DEFAULT_TIMEOUT_MS = 60_000;
/** Hard ceiling on tool-call rounds. Must match the maxRounds passed by runAgentChat. */
const MAX_TOOL_ROUNDS = 6;

export type OpenAiToolDefinition = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type OpenAiConversationMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

function handleFetchChoiceError(error: unknown, signal?: AbortSignal): never {
  if (error instanceof ServiceError) throw error;
  if (signal?.aborted) {
    throw new ServiceError("INTERNAL", "Agent request cancelled.");
  }
  if (error instanceof Error && error.name === "AbortError") {
    throw new ServiceError("INTERNAL", "OpenAI request timed out.");
  }
  throw new ServiceError("INTERNAL", "OpenAI request failed. Try again shortly.");
}

async function executeToolCalls(
  toolCalls: ToolCall[],
  executeTool: (name: string, args: Record<string, unknown>) => Promise<string>,
  transcript: OpenAiConversationMessage[],
): Promise<void> {
  const toolResults = await Promise.all(
    toolCalls.map(async (call) => {
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(call.function.arguments || "{}") as Record<string, unknown>;
      } catch {
        args = {};
      }

      let result: string;
      try {
        result = await executeTool(call.function.name, args);
      } catch (error) {
        result = JSON.stringify({
          error: error instanceof Error ? error.message : "Tool execution failed",
        });
      }

      return {
        role: "tool" as const,
        tool_call_id: call.id,
        content: result,
      };
    }),
  );

  transcript.push(...toolResults);
}

async function fetchChoiceWithTimeout(
  transcript: OpenAiConversationMessage[],
  tools: OpenAiToolDefinition[],
  timeoutMs: number,
  meta: AiCallMeta,
  signal?: AbortSignal,
  onToken?: (delta: string) => void,
): Promise<{ content?: string | null; tool_calls?: ToolCall[] }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener("abort", onExternalAbort);

  try {
    return await fetchOpenAiChoice(transcript, tools, meta, controller.signal, onToken);
  } catch (error) {
    handleFetchChoiceError(error, signal);
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", onExternalAbort);
  }
}

export async function runOpenAiToolLoop(
  messages: OpenAiConversationMessage[],
  tools: OpenAiToolDefinition[],
  executeTool: (name: string, args: Record<string, unknown>) => Promise<string>,
  opts?: AiCallMeta & {
    maxRounds?: number;
    timeoutMs?: number;
    onToken?: (delta: string) => void;
    signal?: AbortSignal;
  },
): Promise<{ content: string; messages: OpenAiConversationMessage[] }> {
  if (!isAnyAiProviderConfigured()) {
    throw new ServiceError(
      "PRECONDITION_FAILED",
      "AI is not configured. Set OPENAI_API_KEY, OPENROUTER_API_KEY, GROQ_API_KEY, GEMINI_API_KEY, or HUGGINGFACE_API_KEY.",
    );
  }

  const maxRounds = opts?.maxRounds ?? MAX_TOOL_ROUNDS;
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const meta: AiCallMeta = {
    task: opts?.task ?? "smart",
    feature: opts?.feature ?? "agent_chat",
    tenantId: opts?.tenantId ?? null,
  };
  const transcript = [...messages];

  for (let round = 0; round < maxRounds; round += 1) {
    if (opts?.signal?.aborted) {
      throw new ServiceError("INTERNAL", "Agent request cancelled.");
    }

    const choice = await fetchChoiceWithTimeout(
      transcript,
      tools,
      timeoutMs,
      meta,
      opts?.signal,
      opts?.onToken,
    );

    if (choice.tool_calls?.length) {
      transcript.push({
        role: "assistant",
        content: choice.content ?? null,
        tool_calls: choice.tool_calls,
      });

      await executeToolCalls(choice.tool_calls, executeTool, transcript);
      continue;
    }

    const content = choice.content?.trim();
    if (!content) {
      throw new ServiceError("INTERNAL", "OpenAI returned an empty response.");
    }

    transcript.push({ role: "assistant", content });
    return { content, messages: transcript };
  }

  throw new ServiceError(
    "INTERNAL",
    "I ran out of steps before completing your request. Try breaking it into smaller tasks.",
  );
}

type StreamDeltaToolCall = {
  index: number;
  id?: string;
  type?: "function";
  function?: { name?: string; arguments?: string };
};

type StreamChunkPayload = {
  choices?: Array<{
    delta?: {
      content?: string;
      tool_calls?: StreamDeltaToolCall[];
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
  };
};

function updateToolCallMap(toolCalls: Map<number, ToolCall>, deltas: StreamDeltaToolCall[]): void {
  for (const toolDelta of deltas) {
    const existing = toolCalls.get(toolDelta.index) ?? {
      id: toolDelta.id ?? "",
      type: "function" as const,
      function: { name: "", arguments: "" },
    };
    if (toolDelta.id) existing.id = toolDelta.id;
    if (toolDelta.function?.name) existing.function.name = toolDelta.function.name;
    if (toolDelta.function?.arguments) {
      existing.function.arguments += toolDelta.function.arguments;
    }
    toolCalls.set(toolDelta.index, existing);
  }
}

function processStreamDataLine(
  line: string,
  toolCalls: Map<number, ToolCall>,
  usageRef: AiUsageCounts,
  onToken?: (delta: string) => void,
): string {
  const trimmed = line.trim();
  if (!trimmed.startsWith("data: ")) return "";
  const dataStr = trimmed.slice(6);
  if (dataStr === "[DONE]") return "";

  let parsed: StreamChunkPayload;
  try {
    parsed = JSON.parse(dataStr) as StreamChunkPayload;
  } catch {
    return "";
  }

  if (parsed.usage) {
    usageRef.promptTokens = parsed.usage.prompt_tokens ?? usageRef.promptTokens;
    usageRef.completionTokens = parsed.usage.completion_tokens ?? usageRef.completionTokens;
  }

  const delta = parsed.choices?.[0]?.delta;
  if (!delta) return "";

  if (delta.tool_calls) {
    updateToolCallMap(toolCalls, delta.tool_calls);
  }

  if (delta.content) {
    onToken?.(delta.content);
    return delta.content;
  }
  return "";
}

async function consumeStreamResponse(
  body: ReadableStream<Uint8Array>,
  onToken?: (delta: string) => void,
): Promise<{ value: { content?: string | null; tool_calls?: ToolCall[] }; usage: AiUsageCounts }> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  const toolCalls = new Map<number, ToolCall>();
  const usageRef: AiUsageCounts = { promptTokens: 0, completionTokens: 0 };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      content += processStreamDataLine(line, toolCalls, usageRef, onToken);
    }
  }

  const tool_calls = toolCalls.size
    ? Array.from(toolCalls.entries())
        .sort(([a], [b]) => a - b)
        .map(([, call]) => call)
    : undefined;

  return { value: { content: content || null, tool_calls }, usage: usageRef };
}

async function parseStaticResponse(
  response: Response,
): Promise<{ value: { content?: string | null; tool_calls?: ToolCall[] }; usage: AiUsageCounts }> {
  const payload = (await response.json()) as {
    usage?: { prompt_tokens?: number; completion_tokens?: number };
    choices?: Array<{ message?: { content?: string | null; tool_calls?: ToolCall[] } }>;
  };
  const choice = payload.choices?.[0]?.message;
  if (!choice) {
    throw new ProviderRequestError("AI returned an empty response.", 502, true);
  }
  return {
    value: choice,
    usage: {
      promptTokens: payload.usage?.prompt_tokens ?? 0,
      completionTokens: payload.usage?.completion_tokens ?? 0,
    },
  };
}

async function fetchOpenAiChoice(
  transcript: OpenAiConversationMessage[],
  tools: OpenAiToolDefinition[],
  meta: AiCallMeta,
  signal: AbortSignal,
  onToken?: (delta: string) => void,
): Promise<{ content?: string | null; tool_calls?: ToolCall[] }> {
  const useStream = Boolean(onToken);

  return executeWithProviderFallback(meta, async (target) => {
    const response = await fetchOpenAi(
      target.endpoint,
      {
        method: "POST",
        headers: target.headers,
        body: JSON.stringify({
          model: target.model,
          messages: transcript,
          tools,
          tool_choice: "auto",
          temperature: 0.2,
          stream: useStream,
        }),
        signal,
      },
      { label: useStream ? `${target.provider}.chat.tools.stream` : `${target.provider}.chat.tools`, maxAttempts: 2 },
    );

    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new ProviderRequestError(
        payload.error?.message?.trim() || "AI request failed. Try again shortly.",
        response.status,
        shouldFailoverStatus(response.status),
      );
    }

    if (!useStream || !response.body) {
      return parseStaticResponse(response);
    }

    return consumeStreamResponse(response.body, onToken);
  });
}
