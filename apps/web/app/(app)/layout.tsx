import type { ReactNode } from "react";
import "~/components/mailos/thread.css";
import "~/components/app/mailos-app.css";
import { MailosAppShell } from "~/components/app/mailos-app-shell";

export default function AppLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <MailosAppShell>{children}</MailosAppShell>;
}
