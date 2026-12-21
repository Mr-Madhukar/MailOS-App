import { describe, expect, it } from "vitest";
import { evaluateRuleConditions, parsePlainEnglishRuleDeterministic } from "./engine";

describe("mail auto-triage rules engine", () => {
  it("parses plain-English invoice rules deterministically", () => {
    const parsed = parsePlainEnglishRuleDeterministic(
      "When stripe sends an invoice, label Finance and archive",
    );
    expect(parsed).toBeTruthy();
    expect(parsed?.conditions.fromIncludes?.toLowerCase()).toBe("stripe");
    expect(parsed?.conditions.keyword).toBe("invoice");
    expect(parsed?.actions.applyLabelName).toBe("Finance");
    expect(parsed?.actions.markCategory).toBe("finance");
    expect(parsed?.actions.archive).toBe(true);
  });

  it("evaluates AND conditions safely without regex", () => {
    const matches = evaluateRuleConditions(
      { fromIncludes: "stripe", keyword: "invoice" },
      { id: "t1", from: "billing@stripe.com", subject: "Your invoice #102", snippet: "Due soon" },
    );
    const misses = evaluateRuleConditions(
      { fromIncludes: "stripe", keyword: "refund" },
      { id: "t2", from: "billing@stripe.com", subject: "Your invoice #102", snippet: "Due soon" },
    );
    expect(matches).toBe(true);
    expect(misses).toBe(false);
  });

  it("returns false when rule has no conditions", () => {
    expect(evaluateRuleConditions({}, { id: "t1", subject: "Anything" })).toBe(false);
  });
});
