/**
 * Pure, DB-free helpers for Hybrid Inbox RAG:
 * - Bounded overlapping text chunking
 * - SHA-256 content hashing (idempotent skip)
 * - Reciprocal Rank Fusion (RRF) merging pgvector + Postgres FTS hits
 * - Safe pgvector literal serialization
 */
import { createHash } from "node:crypto";

export type RagChunkHit = {
  id: string;
  threadId: string;
  sourceType: string;
  sourceRef: string;
  contentText: string;
  subject?: string;
  from?: string;
  date?: string;
  category?: string;
  score: number;
};

export function hashContent(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function findChunkEnd(text: string, start: number, maxChars: number): number {
  const maxEnd = Math.min(start + maxChars, text.length);
  if (maxEnd >= text.length) return maxEnd;

  const breakAt = text.lastIndexOf("\n", maxEnd);
  const spaceAt = text.lastIndexOf(" ", maxEnd);
  const candidate = breakAt > start + maxChars * 0.6 ? breakAt : spaceAt;
  return candidate > start + maxChars * 0.5 ? candidate : maxEnd;
}

export function chunkText(
  raw: string,
  opts?: { maxChars?: number; overlapChars?: number; maxChunks?: number },
): string[] {
  const normalized = raw.replaceAll("\r\n", "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!normalized) return [];

  const maxChars = Math.max(200, opts?.maxChars ?? 1200);
  const overlapChars = Math.min(Math.max(0, opts?.overlapChars ?? 150), Math.floor(maxChars / 2));
  const maxChunks = Math.max(1, opts?.maxChunks ?? 8);

  if (normalized.length <= maxChars) return [normalized];

  const chunks: string[] = [];
  let start = 0;
  while (start < normalized.length && chunks.length < maxChunks) {
    const end = findChunkEnd(normalized, start, maxChars);
    const slice = normalized.slice(start, end).trim();
    if (slice) chunks.push(slice);
    if (end >= normalized.length) break;
    start = Math.max(end - overlapChars, start + 1);
  }
  return chunks;
}

/** Validates finite float numbers and serializes to pgvector literal `[0.1,0.2,...]`. */
export function vectorToPgLiteral(vector: number[]): string {
  const parts: string[] = [];
  for (const val of vector) {
    if (!Number.isFinite(val)) {
      throw new TypeError("Embedding vector contains non-finite value");
    }
    parts.push(val.toFixed(6));
  }
  return `[${parts.join(",")}]`;
}

/** Reciprocal Rank Fusion combining dense vector hits and lexical FTS hits. */
export function mergeHybridRrf<T extends { id: string }>(
  vectorHits: T[],
  ftsHits: T[],
  opts?: { k?: number; limit?: number },
): Array<T & { rrfScore: number }> {
  const k = opts?.k ?? 60;
  const limit = opts?.limit ?? 8;
  const scores = new Map<string, { item: T; score: number }>();

  vectorHits.forEach((item, rank) => {
    const existing = scores.get(item.id);
    const contrib = 1 / (k + rank + 1);
    if (existing) existing.score += contrib;
    else scores.set(item.id, { item, score: contrib });
  });

  ftsHits.forEach((item, rank) => {
    const existing = scores.get(item.id);
    const contrib = 1 / (k + rank + 1);
    if (existing) existing.score += contrib;
    else scores.set(item.id, { item, score: contrib });
  });

  return Array.from(scores.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => ({ ...entry.item, rrfScore: Number(entry.score.toFixed(6)) }));
}
