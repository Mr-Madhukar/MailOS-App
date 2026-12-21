import type { ReactNode } from "react";

import "~/components/mailos/thread.css";

export default function PrivacyLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <div className="mailos-page mailos-privacy-shell">{children}</div>;
}
