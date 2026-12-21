/**
 * Lightweight background dispatcher for Tier 1 time-triggered actions:
 *   1. Due scheduled queue items (Undo Send buffer & "Send Later").
 *   2. Due snoozed threads (restore INBOX label + emit SSE sync event).
 *
 * Uses an in-flight guard to avoid overlapping ticks and a short leader lock
 * when Redis is configured across multiple replicas.
 */
import { logger } from "@repo/logger";
import { acquireLeaderLock } from "@repo/services/cache/leader-lock";
import { getQueueService } from "@repo/services/queue";
import { unsnoozeDueThreads } from "../services/inbox";

const DISPATCH_INTERVAL_MS = 10_000;
const LEADER_LOCK_TTL_MS = 9_000;
const LEADER_LOCK_NAME = "tier1-scheduled-dispatch";

let inFlight = false;
let timer: ReturnType<typeof setInterval> | null = null;

function formatErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  try {
    return JSON.stringify(error);
  } catch {
    return "Unknown error";
  }
}

export async function runScheduledDispatchTick(): Promise<{
  dispatchedQueue: number;
  unsnoozedThreads: number;
}> {
  if (inFlight) return { dispatchedQueue: 0, unsnoozedThreads: 0 };
  inFlight = true;

  try {
    const isLeader = await acquireLeaderLock(LEADER_LOCK_NAME, LEADER_LOCK_TTL_MS);
    if (!isLeader) return { dispatchedQueue: 0, unsnoozedThreads: 0 };

    const queue = getQueueService();
    const [dispatchedQueue, unsnoozedThreads] = await Promise.all([
      queue.dispatchDueScheduled(20).catch((error: unknown) => {
        logger.warn("scheduled-dispatch: queue tick failed", {
          message: formatErrorMessage(error),
        });
        return 0;
      }),
      unsnoozeDueThreads(25).catch((error: unknown) => {
        logger.warn("scheduled-dispatch: snooze tick failed", {
          message: formatErrorMessage(error),
        });
        return 0;
      }),
    ]);

    if (dispatchedQueue > 0 || unsnoozedThreads > 0) {
      logger.info("scheduled-dispatch: tick completed", {
        dispatchedQueue,
        unsnoozedThreads,
      });
    }

    return { dispatchedQueue, unsnoozedThreads };
  } finally {
    inFlight = false;
  }
}

export function startScheduledDispatchJob() {
  if (process.env.VITEST === "true") return;
  if (timer) return;

  timer = setInterval(() => {
    void runScheduledDispatchTick();
  }, DISPATCH_INTERVAL_MS);

  logger.info("scheduled-dispatch: started (10s interval)");
}
