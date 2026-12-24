import { describe, expect, it } from "vitest";
import { chunkText, hashContent, mergeHybridRrf, vectorToPgLiteral } from "./rag-core";

describe("Hybrid RAG core helpers", () => {
  it("chunks long text with overlap and respects maxChunks", () => {
    const long = Array.from({ length: 40 }, (_, i) => `Sentence ${i} about Q4 pricing and invoice terms.`).join(" ");
    const chunks = chunkText(long, { maxChars: 240, overlapChars: 40, maxChunks: 4 });
    expect(chunks).toHaveLength(4);
    expect(chunks[0]!.length).toBeLessThanOrEqual(240);
  });

  it("hashes deterministically for idempotent skip checks", () => {
    expect(hashContent("hello")).toBe(hashContent("hello"));
    expect(hashContent("hello")).not.toBe(hashContent("hello!"));
  });

  it("merges vector and FTS rankings via Reciprocal Rank Fusion", () => {
    const a = { id: "a", label: "both" };
    const b = { id: "b", label: "vec-only" };
    const c = { id: "c", label: "fts-only" };
    const merged = mergeHybridRrf([b, a], [c, a], { k: 60, limit: 3 });
    expect(merged[0]?.id).toBe("a");
    expect(merged).toHaveLength(3);
  });

  it("serializes finite vectors and rejects NaN/Infinity", () => {
    expect(vectorToPgLiteral([0.1, -0.25, 1])).toBe("[0.100000,-0.250000,1.000000]");
    expect(() => vectorToPgLiteral([0.1, Number.NaN])).toThrow();
  });
});
