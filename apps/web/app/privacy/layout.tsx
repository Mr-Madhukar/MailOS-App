import type { ReactNode } from "react";

import "~/components/mailos/mailos.css";

export default function PrivacyLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <div className="mailos-page mailos-privacy-shell">{children}</div>;
}
