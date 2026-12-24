import { describe, expect, it } from "vitest";
import { hasCommitmentCue } from "./commitments";

describe("commitment radar pre-filter", () => {
  it("detects explicit promise and deadline phrasing", () => {
    expect(hasCommitmentCue("I'll send the updated deck by Friday EOD.")).toBe(true);
    expect(hasCommitmentCue("Please send over the signed invoice before the deadline.")).toBe(true);
    expect(hasCommitmentCue("Just checking — we are waiting on your approval.")).toBe(true);
  });

  it("skips casual FYI / newsletter copy without commitment cues", () => {
    expect(hasCommitmentCue("Check out our weekly product blog digest and tips!")).toBe(false);
    expect(hasCommitmentCue("Thanks for joining the webinar!")).toBe(false);
  });
});
