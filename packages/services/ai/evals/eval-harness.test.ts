import { describe, expect, it } from "vitest";
import { runDeterministicAiEvals } from "./runner";

describe("AI Evaluation Harness (golden dataset)", () => {
  it("meets quality thresholds across safety, triage, rules, commitments, and bundles", () => {
    const report = runDeterministicAiEvals();
    expect(report.overallTotal).toBeGreaterThanOrEqual(20);
    for (const cat of report.categories) {
      expect(cat.failures, `${cat.category} failures: ${cat.failures.join(", ")}`).toEqual([]);
      expect(cat.accuracy).toBe(1);
    }
    expect(report.overallAccuracy).toBe(1);
  });
});
