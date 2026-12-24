/**
 * Periodic multi-day playbook runner (reuses leader lock & `executePlaybookForTenant`).
 * Never sends emails autonomously — always stages actions into the HITL Queue.
 */
import db, { eq } from "@repo/database";
import { agentPlaybooksTable } from "@repo/database/schema";
import { logger } from "@repo/logger";
import { acquireLeaderLock } from "@repo/services/cache/leader-lock";
import { executePlaybookForTenant } from "@repo/trpc/server/services";

const PLAYBOOK_INTERVAL_MS = 30 * 60_000;
const LEADER_LOCK_TTL_MS = 5 * 60_000;
const LEADER_LOCK_NAME = "phase3-playbook-runner";

let inFlight = false;
let timer: ReturnType<typeof setInterval> | null = null;

export async function runPlaybooksTick(): Promise<number> {
  if (inFlight) return 0;
  inFlight = true;

  try {
    const isLeader = await acquireLeaderLock(LEADER_LOCK_NAME, LEADER_LOCK_TTL_MS);
    if (!isLeader) return 0;

    const enabled = await db
      .select()
      .from(agentPlaybooksTable)
      .where(eq(agentPlaybooksTable.enabled, true))
      .limit(50);

    let totalQueued = 0;
    const minIntervalMs = 20 * 60 * 60_000; // run each playbook at most once per ~20h

    for (const playbook of enabled) {
      if (playbook.lastRunAt && Date.now() - playbook.lastRunAt.getTime() < minIntervalMs) {
        continue;
      }
      try {
        totalQueued += await executePlaybookForTenant(playbook.userId, playbook);
      } catch (err) {
        logger.warn("playbook-runner: execution failed", {
          playbookId: playbook.id,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return totalQueued;
  } finally {
    inFlight = false;
  }
}

export function startPlaybookRunnerJob() {
  if (process.env.VITEST === "true") return;
  if (timer) return;
  timer = setInterval(() => {
    void runPlaybooksTick();
  }, PLAYBOOK_INTERVAL_MS);
  logger.info("playbook-runner: started (30m interval)");
}
