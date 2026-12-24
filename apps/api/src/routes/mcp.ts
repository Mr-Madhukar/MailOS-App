/**
 * Thread MCP Server — exposes inbox / queue / agent capabilities as MCP tools
 * over HTTP using the JSON-RPC 2.0 / MCP 2024-11 protocol.
 *
 * Endpoint: POST /mcp
 *
 * Supported methods:
 *   initialize          → server info + capabilities
 *   tools/list          → enumerate all tools
 *   tools/call          → invoke a tool
 *
 * Auth: Bearer token = the user's session cookie value, or an API key in
 * the "Authorization: Bearer <key>" header. We re-use the existing session
 * verification from the tRPC context creator.
 *
 * All tools require a valid session; unauthenticated calls receive the
 * standard MCP error response.
 */

import { Router } from "express";
import type { Request, Response } from "express";
import { logger } from "@repo/logger";
import { getInboxService } from "@repo/services/inbox";
import { hybridSearchEmailChunks } from "@repo/services/ai/rag";
import { getQueueService } from "@repo/services/queue";
import { getCalendarService } from "@repo/services/calendar";
import { analyzeInboxThreads, isInboxAiConfigured } from "@repo/services/ai/inbox-priority";
import { generateDailyBrief } from "@repo/services/ai/daily-brief";
import { getSmartReplies } from "@repo/services/ai/smart-reply";
import { getMeetingPrep } from "@repo/services/ai/meeting-prep";
import { getThreadContext } from "@repo/services/ai/thread-context";
import { getMissedFollowUps } from "@repo/services/ai/missed-followups";
import { getContactIntel } from "@repo/services/ai/contact-intel";
import { summarizeThread } from "@repo/services/ai/summarize-thread";
import { detectInjectionAttempt, validateAgentEmailArgs, DEFAULT_AGENT_SEND_CAP } from "@repo/services/ai/agent-guard";
import { incrementCounter } from "../metrics";
import { resolveMcpUserId } from "../mcp-auth";
import { checkDistributedRateLimit } from "@repo/services/cache/rate-limit";
import { AGENT_TOOLS } from "@repo/services";

const skipInTests = () => process.env.VITEST === "true";

async function applyMcpIpRateLimit(req: Request, res: Response): Promise<boolean> {
  if (skipInTests()) return true;
  const ip = req.ip ?? req.socket.remoteAddress ?? "unknown";
  const result = await checkDistributedRateLimit(`mcp:ip:${ip}`, 120, 60_000);
  res.setHeader("RateLimit-Limit", "120");
  res.setHeader("RateLimit-Remaining", String(result.remaining));
  if (!result.allowed) {
    res.status(429).json(rpcError(null, -32000, "Too many requests. Please slow down."));
    return false;
  }
  return true;
}

async function applyMcpUserRateLimit(
  req: Request,
  res: Response,
  userId: string,
): Promise<boolean> {
  if (skipInTests()) return true;
  const result = await checkDistributedRateLimit(`mcp:user:${userId}`, 60, 60_000);
  res.setHeader("RateLimit-Limit", "60");
  res.setHeader("RateLimit-Remaining", String(result.remaining));
  if (!result.allowed) {
    res.status(429).json(rpcError(null, -32000, "Too many requests. Please slow down."));
    return false;
  }
  return true;
}

export const mcpRouter = Router();

// ────────────────────────────────────────────────────────────────────────────
// Types
// ────────────────────────────────────────────────────────────────────────────

type JsonRpcId = string | number | null;

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: JsonRpcId;
  method: string;
  params?: unknown;
}

interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}


// ────────────────────────────────────────────────────────────────────────────
// Tool registry
// ────────────────────────────────────────────────────────────────────────────

const MCP_TOOLS: McpTool[] = AGENT_TOOLS.map((tool) => ({
  name: tool.function.name,
  description: tool.function.description,
  inputSchema: (tool.function.parameters ?? { type: "object", properties: {} }) as Record<string, unknown>,
}));

const MCP_SERVER_VERSION = "2.5.0";

// ────────────────────────────────────────────────────────────────────────────
// JSON-RPC helpers
// ────────────────────────────────────────────────────────────────────────────

function ok(id: JsonRpcId, result: unknown) {
  return { jsonrpc: "2.0", id, result };
}

function rpcError(id: JsonRpcId, code: number, message: string) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function toolResult(content: unknown) {
  return {
    content: [{ type: "text", text: typeof content === "string" ? content : JSON.stringify(content, null, 2) }],
  };
}

function getString(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return fallback;
}

// ────────────────────────────────────────────────────────────────────────────
// Tool executor
// ────────────────────────────────────────────────────────────────────────────

async function handleQueueEmailTool(args: Record<string, unknown>, userId: string, queue: ReturnType<typeof getQueueService>) {
  let validated: { to: string; subject: string; body: string };
  try {
    validated = validateAgentEmailArgs(args);
  } catch (err) {
    return toolResult({
      success: false,
      error: err instanceof Error ? err.message : "Invalid email parameters",
    });
  }
  const injection = detectInjectionAttempt(`${validated.subject}\n${validated.body}`);
  if (injection.flagged) {
    return toolResult({ success: false, error: injection.reason });
  }
  const mode = args.mode === "draft" ? "draft" : "send";
  if (mode === "send") {
    const cap = await checkDistributedRateLimit(
      `mcp:email_send:${userId}`,
      DEFAULT_AGENT_SEND_CAP,
      60_000,
    );
    if (!cap.allowed) {
      return toolResult({
        success: false,
        error: `MCP send limit reached (max ${DEFAULT_AGENT_SEND_CAP} send emails per minute). Use draft mode or wait.`,
      });
    }
  }
  const threadId = typeof args.threadId === "string" ? args.threadId : undefined;
  const item = await queue.enqueueEmail(
    userId,
    {
      mode,
      email: { ...validated, threadId },
      title: mode === "draft" ? `Draft: ${validated.subject}` : `Send: ${validated.subject}`,
      preview: validated.body.slice(0, 240),
    },
    { origin: "agent" },
  );
  return toolResult({ success: true, queueItemId: item.id, status: item.status });
}

async function handleQueueCalendarInviteTool(args: Record<string, unknown>, userId: string, queue: ReturnType<typeof getQueueService>) {
  const summary = getString(args.summary).trim();
  const startDateTime = getString(args.startDateTime).trim();
  const endDateTime = getString(args.endDateTime).trim();
  if (!summary || !startDateTime || !endDateTime) {
    return toolResult({ success: false, error: "summary, startDateTime, and endDateTime are required" });
  }
  const item = await queue.enqueueCalendarInvite(
    userId,
    {
      calendar: {
        summary,
        startDateTime,
        endDateTime,
        description: typeof args.description === "string" ? args.description : undefined,
        location: typeof args.location === "string" ? args.location : undefined,
        timeZone: typeof args.timeZone === "string" ? args.timeZone : undefined,
        attendeeEmails: Array.isArray(args.attendeeEmails)
          ? args.attendeeEmails.map(String)
          : undefined,
        recurrence: Array.isArray(args.recurrence)
          ? args.recurrence.map(String).slice(0, 5)
          : undefined,
      },
      title: `Invite: ${summary}`,
      preview: `${startDateTime} → ${endDateTime}`,
    },
    { origin: "agent" },
  );
  return toolResult({ success: true, queueItemId: item.id, status: item.status });
}

async function handleRescheduleEventTool(args: Record<string, unknown>, userId: string, calendar: ReturnType<typeof getCalendarService>, queue: ReturnType<typeof getQueueService>) {
  const eventId = getString(args.eventId).trim();
  const startDateTime = getString(args.startDateTime).trim();
  const endDateTime = getString(args.endDateTime).trim();
  const timeZone = getString(args.timeZone, "UTC").trim();
  if (!eventId || !startDateTime || !endDateTime) {
    return toolResult({ success: false, error: "eventId, startDateTime, and endDateTime are required" });
  }
  const existing = await calendar.getEvent(userId, eventId);
  if (!existing) return toolResult({ success: false, error: "Event not found" });
  const item = await queue.enqueueCalendarArchive(
    userId,
    {
      archive: {
        eventId,
        summary: existing.summary ?? "Event",
        startDateTime,
        endDateTime,
        timeZone,
        htmlLink: existing.htmlLink,
        recurringEventId: existing.recurringEventId,
      },
      title: `Reschedule: ${existing.summary ?? "Event"}`,
    },
    { origin: "agent" },
  );
  return toolResult({
    success: true,
    queued: true,
    queueItemId: item.id,
    status: item.status,
    message: "Reschedule queued — approve via approve_queue_item or /queue",
  });
}

async function handleCancelEventTool(args: Record<string, unknown>, userId: string, calendar: ReturnType<typeof getCalendarService>, queue: ReturnType<typeof getQueueService>) {
  const eventId = getString(args.eventId).trim();
  if (!eventId) return toolResult({ success: false, error: "eventId is required" });
  const existing = await calendar.getEvent(userId, eventId);
  const item = await queue.enqueueCalendarDelete(
    userId,
    {
      delete: {
        eventId,
        summary: existing?.summary ?? "Event",
        htmlLink: existing?.htmlLink,
        recurringEventId: existing?.recurringEventId,
        cancelWithNotify: true,
      },
      title: `Cancel: ${existing?.summary ?? eventId}`,
    },
    { origin: "agent" },
  );
  return toolResult({
    success: true,
    queued: true,
    queueItemId: item.id,
    status: item.status,
    message: "Cancellation queued — approve via approve_queue_item or /queue",
  });
}

async function handleUpdateEventDetailsTool(args: Record<string, unknown>, userId: string, calendar: ReturnType<typeof getCalendarService>, queue: ReturnType<typeof getQueueService>) {
  const eventId = getString(args.eventId).trim();
  if (!eventId) return toolResult({ success: false, error: "eventId is required" });
  const newSummary = typeof args.summary === "string" ? args.summary.trim() : undefined;
  const description = typeof args.description === "string" ? args.description : undefined;
  const location = typeof args.location === "string" ? args.location : undefined;
  if (!newSummary && !description && !location) {
    return toolResult({ success: false, error: "At least one of summary, description, or location is required" });
  }
  const existing = await calendar.getEvent(userId, eventId);
  if (!existing) return toolResult({ success: false, error: "Event not found" });
  const item = await queue.enqueueCalendarUpdate(
    userId,
    {
      update: {
        eventId,
        summary: existing.summary ?? "Event",
        newSummary,
        description,
        location,
        htmlLink: existing.htmlLink,
      },
      title: `Update: ${existing.summary ?? "Event"}`,
    },
    { origin: "agent" },
  );
  return toolResult({
    success: true,
    queued: true,
    queueItemId: item.id,
    status: item.status,
    message: "Event update queued — approve via approve_queue_item or /queue",
  });
}

async function handleQueueTools(
  name: string,
  args: Record<string, unknown>,
  userId: string,
  queue: ReturnType<typeof getQueueService>,
  calendar: ReturnType<typeof getCalendarService>,
): Promise<{ content: Array<{ type: string; text: string }> } | null> {
  switch (name) {
    case "list_queue": {
      const status = (args.status as string | undefined) ?? "pending";
      const limit = Math.min(Number(args.limit ?? 10), 50);
      const items = await queue.listItems(userId, {
        status: status as "pending" | "approved" | "dismissed",
        limit,
      });
      return toolResult(
        items.map((item) => ({
          id: item.id,
          kind: item.kind,
          title: item.title,
          preview: item.preview,
          status: item.status,
          createdAt: item.createdAt,
        })),
      );
    }
    case "approve_queue_item": {
      const itemId = getString(args.itemId).trim();
      const result = await queue.approve(userId, itemId);
      return toolResult({ ok: true, itemId, status: result.status });
    }
    case "dismiss_queue_item": {
      const itemId = getString(args.itemId).trim();
      await queue.dismiss(userId, itemId);
      return toolResult({ ok: true, itemId });
    }
    case "queue_email":
      return handleQueueEmailTool(args, userId, queue);
    case "queue_calendar_invite":
      return handleQueueCalendarInviteTool(args, userId, queue);
    case "reschedule_event":
      return handleRescheduleEventTool(args, userId, calendar, queue);
    case "cancel_event":
      return handleCancelEventTool(args, userId, calendar, queue);
    case "update_event_details":
      return handleUpdateEventDetailsTool(args, userId, calendar, queue);
    case "quick_add_event": {
      const text = getString(args.text);
      if (!text.trim()) return toolResult({ error: "text is required" });
      const item = await queue.enqueueQuickAddCalendar(userId, { text }, { origin: "agent" });
      return toolResult({ ok: true, queued: item.status !== "approved", item });
    }
    case "send_draft": {
      const draftId = getString(args.draftId).trim();
      if (!draftId) return toolResult({ error: "draftId is required" });
      const item = await queue.enqueueDraftSend(userId, { draftId }, { origin: "agent" });
      return toolResult({ ok: true, queued: item.status !== "approved", item });
    }
    default:
      return null;
  }
}

async function handleListCalendarEventsTool(
  args: Record<string, unknown>,
  userId: string,
  calendar: ReturnType<typeof getCalendarService>,
) {
  const now = new Date();
  const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const threeMonthsAhead = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);
  const timeMin = typeof args.timeMin === "string" ? args.timeMin : monthAgo.toISOString();
  const timeMax = typeof args.timeMax === "string" ? args.timeMax : threeMonthsAhead.toISOString();
  const maxResults = Math.min(Number(args.maxResults ?? 20), 50);
  const query = typeof args.query === "string" ? args.query.trim() : undefined;
  const result = await calendar.listEvents(userId, {
    timeMin,
    timeMax,
    maxResults,
    ...(query ? { q: query } : {}),
  });
  return toolResult(
    result.events.map((e) => ({
      id: e.id,
      summary: e.summary,
      start: e.start,
      end: e.end,
      location: e.location,
      attendees: e.attendees?.length ?? 0,
      htmlLink: e.htmlLink,
    })),
  );
}

async function handleRespondToEventTool(
  args: Record<string, unknown>,
  userId: string,
  calendar: ReturnType<typeof getCalendarService>,
) {
  const eventId = getString(args.eventId).trim();
  const responseRaw = getString(args.response).trim().toLowerCase();
  const response = responseRaw as "accepted" | "declined" | "tentative";
  if (!eventId || !["accepted", "declined", "tentative"].includes(response)) {
    return toolResult({ success: false, error: "eventId and response (accepted/declined/tentative) are required" });
  }
  const updated = await calendar.respondToEvent(userId, eventId, response);
  return toolResult({ success: true, eventId, response, event: updated });
}

async function handleCalendarTools(
  name: string,
  args: Record<string, unknown>,
  userId: string,
  calendar: ReturnType<typeof getCalendarService>,
): Promise<{ content: Array<{ type: string; text: string }> } | null> {
  switch (name) {
    case "list_calendar_events":
      return handleListCalendarEventsTool(args, userId, calendar);
    case "check_free_busy": {
      const startDateTime = getString(args.startDateTime).trim();
      const endDateTime = getString(args.endDateTime).trim();
      const timeZone = getString(args.timeZone, "UTC").trim();
      if (!startDateTime || !endDateTime) {
        return toolResult({ success: false, error: "startDateTime and endDateTime are required" });
      }
      return toolResult(await calendar.checkFreeBusy(userId, { startDateTime, endDateTime, timeZone }));
    }
    case "respond_to_event":
      return handleRespondToEventTool(args, userId, calendar);
    case "get_calendar_event": {
      const eventId = getString(args.eventId).trim();
      if (!eventId) return toolResult({ success: false, error: "eventId is required" });
      const event = await calendar.getEvent(userId, eventId);
      if (!event) return toolResult({ success: false, error: "Event not found or calendar not connected" });
      return toolResult(event);
    }
    case "get_calendar_connection_status":
      return toolResult(await calendar.getConnectionStatus(userId));
    default:
      return null;
  }
}

async function handleRankInboxTool(args: Record<string, unknown>, userId: string, inbox: ReturnType<typeof getInboxService>) {
  const maxResults = Math.min(Number(args.maxResults ?? 20), 30);
  const query = typeof args.query === "string" ? args.query : undefined;
  if (!isInboxAiConfigured()) {
    return toolResult({ error: "OpenAI is not configured. Set OPENAI_API_KEY to enable AI ranking." });
  }
  const result = await inbox.listThreads(userId, { maxResults, query });
  const threads = result.threads.map((t) => ({
    id: t.id,
    snippet: t.snippet ?? "",
    subject: t.subject,
    from: t.fromName ?? t.from,
  }));
  const analysis = await analyzeInboxThreads(threads);
  const threadMap = new Map(result.threads.map((t) => [t.id, t]));
  return toolResult({
    ...analysis,
    threads: analysis.items.map((item) => {
      const t = threadMap.get(item.id);
      return {
        ...item,
        subject: t?.subject ?? "(no subject)",
        from: t?.fromName ?? t?.from ?? "Unknown",
        snippet: t?.snippet?.slice(0, 100),
      };
    }),
  });
}

async function handleFindMeetingSlotsTool(args: Record<string, unknown>, userId: string) {
  const { findMeetingSlots } = await import("@repo/services/ai/meeting-slots");
  const result = await findMeetingSlots({
    tenantId: userId,
    durationMinutes: Math.max(15, Math.min(480, Number(args.durationMinutes ?? 30))),
    preferredStartDate: typeof args.preferredStartDate === "string" ? args.preferredStartDate : undefined,
    preferredEndDate: typeof args.preferredEndDate === "string" ? args.preferredEndDate : undefined,
    timeZone: typeof args.timeZone === "string" ? args.timeZone : undefined,
    attendeeEmail: typeof args.attendeeEmail === "string" ? args.attendeeEmail : undefined,
    context: typeof args.context === "string" ? args.context : undefined,
  });
  return toolResult(result);
}

async function handleContactIntelTool(args: Record<string, unknown>, userId: string) {
  const email = getString(args.email).trim();
  const contactName = typeof args.name === "string" ? args.name.trim() : undefined;
  if (!email) return toolResult({ success: false, error: "email is required" });
  const intel = await getContactIntel({ tenantId: userId, email, name: contactName });
  return toolResult(intel);
}

async function handleAiTools(
  name: string,
  args: Record<string, unknown>,
  userId: string,
  inbox: ReturnType<typeof getInboxService>,
): Promise<{ content: Array<{ type: string; text: string }> } | null> {
  switch (name) {
    case "rank_inbox":
      return handleRankInboxTool(args, userId, inbox);
    case "get_daily_brief": {
      const timeZone = typeof args.timeZone === "string" ? args.timeZone : "UTC";
      return toolResult(await generateDailyBrief({ tenantId: userId, timeZone }));
    }
    case "get_smart_replies": {
      const threadId = getString(args.threadId).trim();
      if (!threadId) return toolResult({ success: false, error: "threadId is required" });
      return toolResult(await getSmartReplies({ tenantId: userId, threadId }));
    }
    case "get_meeting_prep": {
      const eventId = getString(args.eventId).trim();
      const timeZone = getString(args.timeZone, "UTC").trim();
      if (!eventId) return toolResult({ success: false, error: "eventId is required" });
      return toolResult(await getMeetingPrep({ tenantId: userId, eventId, timeZone }));
    }
    case "get_thread_context": {
      const threadId = getString(args.threadId).trim();
      if (!threadId) return toolResult({ success: false, error: "threadId is required" });
      return toolResult(await getThreadContext({ tenantId: userId, threadId }));
    }
    case "get_missed_followups": {
      const timeZone = getString(args.timeZone, "UTC").trim();
      const followups = await getMissedFollowUps({ tenantId: userId, timeZone });
      return toolResult({ followups, count: followups.length });
    }
    case "get_contact_intel":
      return handleContactIntelTool(args, userId);
    case "summarize_thread": {
      const threadId = getString(args.threadId).trim();
      if (!threadId) return toolResult({ success: false, error: "threadId is required" });
      return toolResult(await summarizeThread({ tenantId: userId, threadId }));
    }
    case "find_meeting_slots":
      return handleFindMeetingSlotsTool(args, userId);
    default:
      return null;
  }
}

async function handleCreateDraftTool(
  args: Record<string, unknown>,
  userId: string,
  inbox: ReturnType<typeof getInboxService>,
) {
  const to = getString(args.to).trim();
  const subject = getString(args.subject).trim();
  const body = getString(args.body).trim();
  if (!to || !subject || !body) return toolResult({ success: false, error: "to, subject, and body are required" });
  const draft = await inbox.createDraft(userId, {
    to,
    subject,
    body,
    threadId: typeof args.threadId === "string" ? args.threadId : undefined,
    cc: typeof args.cc === "string" ? args.cc : undefined,
    bcc: typeof args.bcc === "string" ? args.bcc : undefined,
  });
  return toolResult({ success: true, draftId: draft.id, subject, to });
}

async function handleUpdateDraftTool(
  args: Record<string, unknown>,
  userId: string,
  inbox: ReturnType<typeof getInboxService>,
) {
  const draftId = getString(args.draftId).trim();
  const to = getString(args.to).trim();
  const subject = getString(args.subject).trim();
  const body = getString(args.body).trim();
  if (!draftId || !to || !subject) return toolResult({ error: "draftId, to, and subject are required" });
  const result = await inbox.updateDraft(userId, draftId, {
    to, subject, body,
    threadId: typeof args.threadId === "string" ? args.threadId : undefined,
    cc: typeof args.cc === "string" ? args.cc : undefined,
    bcc: typeof args.bcc === "string" ? args.bcc : undefined,
  });
  return toolResult({ ok: true, ...result });
}

async function handleDraftTools(
  name: string,
  args: Record<string, unknown>,
  userId: string,
  inbox: ReturnType<typeof getInboxService>,
): Promise<{ content: Array<{ type: string; text: string }> } | null> {
  switch (name) {
    case "delete_draft": {
      const draftId = getString(args.draftId).trim();
      if (!draftId) return toolResult({ success: false, error: "draftId is required" });
      await inbox.deleteDraft(userId, draftId);
      return toolResult({ success: true, draftId, action: "deleted" });
    }
    case "list_drafts": {
      const maxResults = Math.min(25, Math.max(1, Number(args.maxResults ?? 10)));
      return toolResult(await inbox.listDrafts(userId, { maxResults }));
    }
    case "get_draft": {
      const draftId = getString(args.draftId).trim();
      if (!draftId) return toolResult({ success: false, error: "draftId is required" });
      const draft = await inbox.getDraft(userId, draftId);
      if (!draft) return toolResult({ success: false, error: "Draft not found" });
      return toolResult(draft);
    }
    case "create_draft_email":
      return handleCreateDraftTool(args, userId, inbox);
    case "update_draft":
      return handleUpdateDraftTool(args, userId, inbox);
    default:
      return null;
  }
}

function parseDbSearchPagination(args: Record<string, unknown>) {
  return {
    query: typeof args.query === "string" ? args.query : undefined,
    limit: args.limit != null ? Number(args.limit) : undefined,
    offset: args.offset != null ? Number(args.offset) : undefined,
  };
}

async function handleDbSearchTools(
  name: string,
  args: Record<string, unknown>,
  userId: string,
  inbox: ReturnType<typeof getInboxService>,
  calendar: ReturnType<typeof getCalendarService>,
): Promise<{ content: Array<{ type: string; text: string }> } | null> {
  const pagination = parseDbSearchPagination(args);
  switch (name) {
    case "search_threads_db":
      return toolResult(await inbox.searchThreadsDb(userId, pagination));
    case "search_messages_db":
      return toolResult(await inbox.searchMessagesDb(userId, {
        ...pagination,
        from: typeof args.from === "string" ? args.from : undefined,
      }));
    case "search_events_db":
      return toolResult(await calendar.searchEventsDb(userId, pagination));
    case "search_calendars_db":
      return toolResult(await calendar.searchCalendarsDb(userId, pagination));
    case "search_drafts_db":
      return toolResult(await inbox.searchDraftsDb(userId, { limit: pagination.limit, offset: pagination.offset }));
    case "search_labels_db":
      return toolResult(await inbox.searchLabelsDb(userId, {
        limit: pagination.limit,
        offset: pagination.offset,
        name: typeof args.name === "string" ? args.name : undefined,
      }));
    default:
      return null;
  }
}

async function listOrSearchThreads(
  inbox: ReturnType<typeof getInboxService>,
  userId: string,
  opts: { maxResults: number; query?: string },
) {
  const result = await inbox.listThreads(userId, opts);
  return toolResult(
    result.threads.map((t) => ({
      id: t.id,
      subject: t.subject ?? "(no subject)",
      from: t.fromName ?? t.from ?? "Unknown",
      snippet: t.snippet?.slice(0, 120),
      unread: t.unread,
      date: t.date,
    })),
  );
}

async function handleEmailQueryTools(
  name: string,
  args: Record<string, unknown>,
  userId: string,
  inbox: ReturnType<typeof getInboxService>,
): Promise<{ content: Array<{ type: string; text: string }> } | null> {
  switch (name) {
    case "list_inbox": {
      const maxResults = Math.min(Number(args.maxResults ?? 20), 50);
      const query = typeof args.query === "string" ? args.query : undefined;
      return listOrSearchThreads(inbox, userId, { maxResults, query });
    }
    case "search_inbox": {
      const query = getString(args.query);
      const maxResults = Math.min(Number(args.maxResults ?? 10), 50);
      return listOrSearchThreads(inbox, userId, { maxResults, query });
    }
    case "search_inbox_semantic": {
      const query = getString(args.query).trim();
      if (!query) return toolResult({ error: "query is required" });
      const limit = Math.min(Math.max(Number(args.limit ?? 6), 1), 15);
      return toolResult(await hybridSearchEmailChunks(userId, query, { limit }));
    }
    case "get_thread": {
      const threadId = getString(args.threadId).trim();
      const thread = await inbox.getThread(userId, threadId);
      if (!thread) return toolResult({ error: "Thread not found" });
      return toolResult(thread);
    }
    case "get_gmail_connection_status":
      return toolResult(await inbox.getConnectionStatus(userId));
    case "list_labels":
      return toolResult(await inbox.listLabels(userId));
    case "list_messages": {
      const result = await inbox.listMessages(userId, {
        maxResults: args.maxResults != null ? Number(args.maxResults) : undefined,
        q: typeof args.q === "string" ? args.q : undefined,
        labelIds: Array.isArray(args.labelIds) ? args.labelIds.map(String) : undefined,
      });
      return toolResult(result);
    }
    default:
      return null;
  }
}

async function handleThreadStatusTools(
  name: string,
  threadId: string,
  userId: string,
  inbox: ReturnType<typeof getInboxService>,
): Promise<{ content: Array<{ type: string; text: string }> } | null> {
  const actions: Record<string, () => Promise<unknown>> = {
    archive_thread: async () => {
      await inbox.archiveThread(userId, threadId);
      return { success: true, threadId };
    },
    star_thread: async () => {
      await inbox.starThread(userId, threadId);
      return { success: true, threadId, action: "starred" };
    },
    unstar_thread: async () => {
      await inbox.unstarThread(userId, threadId);
      return { success: true, threadId, action: "unstarred" };
    },
    mark_important: async () => {
      await inbox.markImportant(userId, threadId);
      return { success: true, threadId, action: "marked_important" };
    },
    mark_not_important: async () => {
      await inbox.markNotImportant(userId, threadId);
      return { success: true, threadId, action: "marked_not_important" };
    },
    trash_thread: async () => {
      await inbox.trashThread(userId, threadId);
      return { success: true, threadId, action: "trashed" };
    },
    untrash_thread: async () => {
      await inbox.untrashThread(userId, threadId);
      return { ok: true, threadId, untrashed: true };
    },
    delete_thread: async () => {
      await inbox.deleteThread(userId, threadId);
      return { ok: true, threadId, deleted: true };
    },
    mark_thread_read: async () => {
      await inbox.markThreadRead(userId, threadId);
      return { success: true, threadId, action: "marked_read" };
    },
    mark_thread_unread: async () => {
      await inbox.markThreadUnread(userId, threadId);
      return { ok: true, threadId };
    },
    mute_thread: async () => {
      await inbox.muteThread(userId, threadId);
      return { ok: true, threadId, muted: true };
    },
    unmute_thread: async () => {
      await inbox.unmuteThread(userId, threadId);
      return { ok: true, threadId, muted: false };
    },
  };

  const action = actions[name];
  if (!action) return null;
  if (!threadId) return toolResult({ success: false, error: "threadId is required" });

  return toolResult(await action());
}

function parseOptionalStringArray(value: unknown): string[] | undefined {
  return Array.isArray(value) ? value.map(String) : undefined;
}

async function handleSingleLabelTool(
  name: string,
  args: Record<string, unknown>,
  userId: string,
  inbox: ReturnType<typeof getInboxService>,
): Promise<{ content: Array<{ type: string; text: string }> } | null> {
  if (name !== "apply_label" && name !== "remove_label") return null;
  const threadId = getString(args.threadId).trim();
  const labelId = getString(args.labelId).trim();
  if (!threadId || !labelId) return toolResult({ success: false, error: "threadId and labelId are required" });
  if (name === "apply_label") {
    await inbox.applyLabel(userId, threadId, labelId);
  } else {
    await inbox.removeLabel(userId, threadId, labelId);
  }
  return toolResult({ success: true, threadId, labelId });
}

async function handleBatchModifyThreadsTool(
  args: Record<string, unknown>,
  userId: string,
  inbox: ReturnType<typeof getInboxService>,
) {
  const threadIds = parseOptionalStringArray(args.threadIds) ?? [];
  if (threadIds.length === 0) return toolResult({ error: "threadIds is required" });
  const result = await inbox.batchModifyThreads(userId, {
    threadIds,
    addLabelIds: parseOptionalStringArray(args.addLabelIds),
    removeLabelIds: parseOptionalStringArray(args.removeLabelIds),
  });
  return toolResult({ ok: true, ...result });
}

async function handleModifyMessageTool(
  args: Record<string, unknown>,
  userId: string,
  inbox: ReturnType<typeof getInboxService>,
) {
  const messageId = getString(args.messageId).trim();
  if (!messageId) return toolResult({ error: "messageId is required" });
  await inbox.modifyMessage(userId, messageId, {
    addLabelIds: parseOptionalStringArray(args.addLabelIds),
    removeLabelIds: parseOptionalStringArray(args.removeLabelIds),
  });
  return toolResult({ ok: true, messageId });
}

async function handleEmailLabelTools(
  name: string,
  args: Record<string, unknown>,
  userId: string,
  inbox: ReturnType<typeof getInboxService>,
): Promise<{ content: Array<{ type: string; text: string }> } | null> {
  const singleResult = await handleSingleLabelTool(name, args, userId, inbox);
  if (singleResult) return singleResult;
  if (name === "batch_modify_threads") return handleBatchModifyThreadsTool(args, userId, inbox);
  if (name === "modify_message") return handleModifyMessageTool(args, userId, inbox);
  return null;
}

async function handleEmailMutationTools(
  name: string,
  args: Record<string, unknown>,
  userId: string,
  inbox: ReturnType<typeof getInboxService>,
): Promise<{ content: Array<{ type: string; text: string }> } | null> {
  const threadId = getString(args.threadId).trim();
  const statusResult = await handleThreadStatusTools(name, threadId, userId, inbox);
  if (statusResult) return statusResult;
  return handleEmailLabelTools(name, args, userId, inbox);
}

async function handleEmailTools(
  name: string,
  args: Record<string, unknown>,
  userId: string,
  inbox: ReturnType<typeof getInboxService>,
): Promise<{ content: Array<{ type: string; text: string }> } | null> {
  const queryResult = await handleEmailQueryTools(name, args, userId, inbox);
  if (queryResult) return queryResult;
  return handleEmailMutationTools(name, args, userId, inbox);
}

async function callTool(
  name: string,
  args: Record<string, unknown>,
  userId: string,
): Promise<{ content: Array<{ type: string; text: string }> }> {
  const inbox = getInboxService();
  const queue = getQueueService();
  const calendar = getCalendarService();

  incrementCounter(`mcp.tool.${name}`);

  const queueResult = await handleQueueTools(name, args, userId, queue, calendar);
  if (queueResult) return queueResult;

  const calResult = await handleCalendarTools(name, args, userId, calendar);
  if (calResult) return calResult;

  const aiResult = await handleAiTools(name, args, userId, inbox);
  if (aiResult) return aiResult;

  const draftResult = await handleDraftTools(name, args, userId, inbox);
  if (draftResult) return draftResult;

  const dbResult = await handleDbSearchTools(name, args, userId, inbox, calendar);
  if (dbResult) return dbResult;

  const emailResult = await handleEmailTools(name, args, userId, inbox);
  if (emailResult) return emailResult;

  throw Object.assign(new Error(`Unknown tool: ${name}`), { code: -32601 });
}

// ────────────────────────────────────────────────────────────────────────────
// Route handler
// ────────────────────────────────────────────────────────────────────────────

mcpRouter.get("/", (_req: Request, res: Response) => {
  return res.json({
    name: "mailos-mcp",
    version: MCP_SERVER_VERSION,
    description: "MailOS MCP server — Gmail inbox + approval queue tools for AI assistants",
    protocol: "MCP 2024-11 / JSON-RPC 2.0",
    endpoint: "/mcp",
    corsairOfficialMcp: {
      endpoint: "/mcp/corsair",
      tools: ["corsair_setup", "list_operations", "get_schema", "run_script"],
      package: "@corsair-dev/mcp",
    },
    tools: MCP_TOOLS.map((t) => t.name),
  });
});

function handleMcpDiscovery(method: string, id: JsonRpcId, res: Response): Response {
  if (method === "initialize") {
    return res.json(
      ok(id, {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {}, resources: {}, prompts: {} },
        serverInfo: { name: "mailos-mcp", version: MCP_SERVER_VERSION },
      }),
    );
  }

  if (method === "tools/list") {
    return res.json(ok(id, { tools: MCP_TOOLS }));
  }

  if (method === "resources/list") {
    return res.json(ok(id, {
      resources: [
        {
          uri: "thread://inbox",
          name: "Gmail Inbox",
          description: "Current Gmail inbox threads fetched via Corsair SDK. Use list_inbox or search_inbox tools to read.",
          mimeType: "application/json",
        },
        {
          uri: "thread://queue",
          name: "Approval Queue",
          description: "Pending AI-composed emails and calendar invites awaiting user approval. Use list_queue tool to read.",
          mimeType: "application/json",
        },
        {
          uri: "thread://brief",
          name: "Daily Brief",
          description: "AI-generated daily productivity brief (Corsair Gmail + Calendar + OpenAI). Use get_daily_brief tool to read.",
          mimeType: "application/json",
        },
        {
          uri: "thread://calendar",
          name: "Google Calendar",
          description: "Upcoming calendar events fetched via Corsair Calendar SDK. Use list_calendar_events or check_free_busy tools.",
          mimeType: "application/json",
        },
      ],
    }));
  }

  if (method === "prompts/list") {
    return res.json(ok(id, {
      prompts: [
        {
          name: "daily_brief",
          description: "Generate a personalised daily brief from Gmail + Calendar via Corsair",
          arguments: [{ name: "timeZone", description: "IANA timezone (e.g. Asia/Kolkata)", required: false }],
        },
        {
          name: "meeting_prep",
          description: "Prepare talking points, agenda, and risks for an upcoming calendar event",
          arguments: [
            { name: "eventId", description: "Google Calendar event id", required: true },
            { name: "timeZone", description: "IANA timezone", required: false },
          ],
        },
        {
          name: "smart_reply",
          description: "Generate 3 AI smart-reply suggestions for a Gmail thread via Corsair",
          arguments: [{ name: "threadId", description: "Gmail thread id", required: true }],
        },
        {
          name: "contact_intel",
          description: "Get relationship intelligence for a contact: history, response rate, recommended next action",
          arguments: [
            { name: "email", description: "Contact email address", required: true },
            { name: "name", description: "Contact display name", required: false },
          ],
        },
        {
          name: "missed_followups",
          description: "Find calendar meetings from the past 2 weeks that had no follow-up email sent",
          arguments: [{ name: "timeZone", description: "IANA timezone", required: false }],
        },
      ],
    }));
  }

  return res.json(ok(id, {}));
}

function handleMcpPromptsGet(body: JsonRpcRequest, id: JsonRpcId, res: Response): Response {
  const params = (body.params ?? {}) as Record<string, unknown>;
  const name = getString(params.name).trim();
  const args = (params.arguments ?? {}) as Record<string, string>;
  const contactNameSuffix = args.name ? ` and name="${args.name}"` : "";
  const promptMap: Record<string, string> = {
    daily_brief: `Call get_daily_brief with timeZone="${args.timeZone ?? "UTC"}" to generate a personalised daily brief from Gmail and Google Calendar via Corsair SDK.`,
    meeting_prep: `Call get_meeting_prep with eventId="${args.eventId ?? ""}" and timeZone="${args.timeZone ?? "UTC"}" to prepare talking points, agenda risks, and related emails for this calendar event.`,
    smart_reply: `Call get_smart_replies with threadId="${args.threadId ?? ""}" to generate 3 context-aware reply suggestions for this Gmail thread.`,
    contact_intel: `Call get_contact_intel with email="${args.email ?? ""}"${contactNameSuffix} to retrieve relationship intelligence: interaction history, response rate, recent topics, and recommended next action.`,
    missed_followups: `Call get_missed_followups with timeZone="${args.timeZone ?? "UTC"}" to find calendar meetings from the past 2 weeks that had no follow-up email sent.`,
  };
  const text = promptMap[name];
  if (!text) return res.status(404).json(rpcError(id, -32601, `Prompt not found: ${name}`));
  return res.json(ok(id, { description: name, messages: [{ role: "user", content: { type: "text", text } }] }));
}

async function fetchResourceContent(uri: string, userId: string): Promise<unknown> {
  if (uri === "thread://inbox") {
    const inbox = getInboxService();
    return await inbox.listThreads(userId, { maxResults: 20 });
  }
  if (uri === "thread://queue") {
    const queue = getQueueService();
    const items = await queue.listItems(userId, { status: "pending" });
    return { items, count: items.length };
  }
  if (uri === "thread://brief") {
    const { generateDailyBrief } = await import("@repo/services/ai/daily-brief");
    return await generateDailyBrief({ tenantId: userId, timeZone: "UTC" });
  }
  if (uri === "thread://calendar") {
    const calendar = getCalendarService();
    const now = new Date();
    const timeMax = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
    return await calendar.listEvents(userId, { timeMin: now.toISOString(), timeMax, maxResults: 20 });
  }
  return null;
}

async function handleMcpResourcesRead(req: Request, res: Response, body: JsonRpcRequest, id: JsonRpcId): Promise<Response | void> {
  const params = (body.params ?? {}) as Record<string, unknown>;
  const uri = getString(params.uri).trim();
  const userId = await resolveMcpUserId(req);
  if (!userId) {
    return res.status(401).json(rpcError(id, -32001, "Authentication required to read resources"));
  }
  const userLimitOk = await applyMcpUserRateLimit(req, res, userId);
  if (!userLimitOk) return;

  try {
    const content = await fetchResourceContent(uri, userId);
    if (!content) {
      return res.status(404).json(rpcError(id, -32601, `Unknown resource URI: ${uri}`));
    }
    return res.json(ok(id, {
      contents: [{ uri, mimeType: "application/json", text: JSON.stringify(content, null, 2) }],
    }));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json(rpcError(id, -32603, `Failed to read resource: ${msg}`));
  }
}

async function handleMcpToolsCall(req: Request, res: Response, body: JsonRpcRequest, id: JsonRpcId): Promise<Response | void> {
  const params = (body.params ?? {}) as Record<string, unknown>;
  const toolName = getString(params.name).trim();
  const toolArgs = (params.arguments ?? {}) as Record<string, unknown>;

  const userId = await resolveMcpUserId(req);
  if (!userId) {
    return res.status(401).json(rpcError(id, -32001, "Authentication required"));
  }

  const userLimitOk = await applyMcpUserRateLimit(req, res, userId);
  if (!userLimitOk) return;

  const result = await callTool(toolName, toolArgs, userId);
  return res.json(ok(id, result));
}

mcpRouter.post("/", async (req: Request, res: Response) => {
  const body = req.body as JsonRpcRequest;

  if (body?.jsonrpc !== "2.0" || typeof body?.method !== "string") {
    return res
      .status(400)
      .json(rpcError(body?.id ?? null, -32600, "Invalid JSON-RPC request"));
  }

  const id = body.id ?? null;
  const method = body.method;

  // Throttle unauthenticated discovery traffic by IP only (never trust client user headers).
  const publicMethods = new Set(["initialize", "tools/list", "resources/list", "prompts/list", "notifications/initialized"]);
  if (publicMethods.has(method)) {
    const ipLimitOk = await applyMcpIpRateLimit(req, res);
    if (!ipLimitOk) return;
  }

  try {
    if (publicMethods.has(method)) {
      return handleMcpDiscovery(method, id, res);
    }
    if (method === "prompts/get") {
      return handleMcpPromptsGet(body, id, res);
    }
    if (method === "resources/read") {
      return await handleMcpResourcesRead(req, res, body, id);
    }
    if (method === "tools/call") {
      return await handleMcpToolsCall(req, res, body, id);
    }

    return res.status(404).json(rpcError(id, -32601, `Method not found: ${method}`));
  } catch (error) {
    const code = (error as { code?: number }).code ?? -32603;
    const message = error instanceof Error ? error.message : String(error);
    logger.warn("MCP tool call failed", { method, error: message });
    return res.status(500).json(rpcError(id, code, message));
  }
});
