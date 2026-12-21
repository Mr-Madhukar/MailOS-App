import { Suspense } from "react";
import { MailosLanding } from "~/components/mailos/mailos-landing";
import { MailosAuthProvider } from "~/components/mailos/mailos-auth-provider";

export default function Home() {
  return (
    <Suspense>
      <MailosAuthProvider>
        <MailosLanding />
      </MailosAuthProvider>
    </Suspense>
  );
}
