import { describe, expect, it } from "vitest";
import { classifyThread } from "./classify-thread";

describe("classifyThread", () => {
  it("prioritizes explicit VIP senders", () => {
    const category = classifyThread(
      { from: "ceo@investor.com", subject: "Weekly invoice" },
      { vipEmails: new Set(["ceo@investor.com"]) },
    );
    expect(category).toBe("vip");
  });

  it("classifies finance invoices and receipts", () => {
    expect(
      classifyThread({ from: "billing@stripe.com", subject: "Your receipt from Stripe" }),
    ).toBe("finance");
    expect(
      classifyThread({ from: "ap@acme.com", subject: "Invoice #4012 due Friday" }),
    ).toBe("finance");
  });

  it("classifies newsletters using List-Unsubscribe header signal", () => {
    expect(
      classifyThread({ from: "editor@tech.io", subject: "Hello", hasUnsubscribe: true }),
    ).toBe("newsletters");
  });

  it("classifies same-domain corporate mail as team", () => {
    expect(
      classifyThread(
        { from: "rahul@mailos.dev", subject: "Q1 roadmap" },
        { userEmail: "madhu@mailos.dev" },
      ),
    ).toBe("team");
  });

  it("does not classify consumer Gmail domains as team", () => {
    expect(
      classifyThread(
        { from: "stranger@gmail.com", subject: "Hello" },
        { userEmail: "madhu@gmail.com" },
      ),
    ).toBe("primary");
  });

  it("classifies automated notifications as updates", () => {
    expect(
      classifyThread({ from: "noreply@github.com", subject: "Your build failed" }),
    ).toBe("updates");
  });

  it("classifies starred personal emails as vip", () => {
    expect(
      classifyThread({ from: "friend@example.com", subject: "Coffee?", labelIds: ["STARRED"] }),
    ).toBe("vip");
  });
});
