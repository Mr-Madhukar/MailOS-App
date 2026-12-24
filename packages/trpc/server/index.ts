import { router } from "./trpc";

import { healthRouter } from "./routes/health/route";
import { authRouter } from "./routes/auth/route";
import { inboxRouter } from "./routes/inbox/route";
import { calendarRouter } from "./routes/calendar/route";
import { queueRouter } from "./routes/queue/route";
import { aiRouter } from "./routes/ai/route";
import { agentRouter } from "./routes/agent/route";
import { contactsRouter } from "./routes/contacts/route";
import { settingsRouter } from "./routes/settings/route";
import { observabilityRouter } from "./routes/observability/route";
import { briefRouter } from "./routes/brief/route";
import { snippetsRouter } from "./routes/snippets/route";
import { bookingRouter } from "./routes/booking/route";
import { rulesRouter } from "./routes/rules/route";
import { ragRouter } from "./routes/rag/route";
import { commitmentsRouter } from "./routes/commitments/route";
import { playbooksRouter } from "./routes/playbooks/route";
import { financeRouter } from "./routes/finance/route";

export const serverRouter = router({
  health: healthRouter,
  auth: authRouter,
  inbox: inboxRouter,
  calendar: calendarRouter,
  queue: queueRouter,
  ai: aiRouter,
  agent: agentRouter,
  contacts: contactsRouter,
  settings: settingsRouter,
  observability: observabilityRouter,
  brief: briefRouter,
  snippets: snippetsRouter,
  booking: bookingRouter,
  rules: rulesRouter,
  rag: ragRouter,
  commitments: commitmentsRouter,
  playbooks: playbooksRouter,
  finance: financeRouter,
});

export const openApiRouter = serverRouter;

export { createContext } from "./context";
export type ServerRouter = typeof serverRouter;
