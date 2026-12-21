import type { Metadata } from "next";
import type { ReactNode } from "react";
import "~/components/mailos/mailos.css";
import "~/components/app/mailos-app.css";

export const metadata: Metadata = {
  title: "Book a meeting · MailOS",
  description: "Pick an open time slot and send a meeting request powered by MailOS.",
};

export default function BookingLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <div className="mailos-page mailos-book-shell">{children}</div>;
}
