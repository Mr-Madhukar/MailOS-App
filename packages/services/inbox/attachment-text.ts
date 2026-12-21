/**
 * Safe bounded attachment text extractor for AI reading.
 * Supports plain-text formats (txt, csv, md, json) and lightweight pure-JS PDF text extraction
 * with built-in node:zlib — zero native deps, strict byte limits to avoid zip-bombs / DoS.
 */
import zlib from "node:zlib";

export const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024; // 2 MB cap
export const MAX_EXTRACTED_TEXT_CHARS = 6_000;
const MAX_PDF_INFLATED_BYTES = 512 * 1024; // 512 KB per stream cap

const TEXT_MIME_PREFIXES = ["text/plain", "text/csv", "text/markdown", "application/json"];
const TEXT_EXTENSIONS = [".txt", ".csv", ".md", ".json", ".log"];

export function isReadableAttachment(filename: string, mimeType: string): boolean {
  const mime = mimeType.trim().toLowerCase();
  const name = filename.trim().toLowerCase();
  if (mime === "application/pdf" || name.endsWith(".pdf")) return true;
  if (TEXT_MIME_PREFIXES.some((prefix) => mime.startsWith(prefix))) return true;
  return TEXT_EXTENSIONS.some((ext) => name.endsWith(ext));
}

function stripControlChars(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    const isUnsafeControl =
      code <= 0x08 ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0x7f;
    out += isUnsafeControl ? " " : raw[i];
  }
  return out;
}

function cleanExtractedText(raw: string): string {
  return stripControlChars(raw)
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_EXTRACTED_TEXT_CHARS);
}

function unescapePdfLiteral(str: string): string {
  return str
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, " ")
    .replace(/\\t/g, " ")
    .replace(/\\\(/g, "(")
    .replace(/\\\)/g, ")")
    .replace(/\\\\/g, "\\");
}

function extractPdfOperators(chunk: string): string[] {
  const pieces: string[] = [];
  // Literal text strings passed to Tj or inside TJ arrays
  const tjMatches = chunk.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g);
  for (const m of tjMatches) {
    if (m[1]) pieces.push(unescapePdfLiteral(m[1]));
  }
  const tjArrayMatches = chunk.matchAll(/\[([\s\S]*?)\]\s*TJ/g);
  for (const arr of tjArrayMatches) {
    const inner = arr[1] ?? "";
    const parts = inner.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g);
    const joined: string[] = [];
    for (const p of parts) {
      if (p[1]) joined.push(unescapePdfLiteral(p[1]));
    }
    if (joined.length > 0) pieces.push(joined.join(""));
  }
  return pieces;
}

/**
 * Pure-JS best-effort text extraction from text-based PDFs (FlateDecode or raw streams).
 * Handles invoices, receipts, and typed docs cleanly without heavy native binaries.
 */
export function extractTextFromPdfBuffer(buffer: Buffer): string {
  if (buffer.length === 0 || buffer.length > MAX_ATTACHMENT_BYTES) return "";

  const latin = buffer.toString("latin1");
  const fragments: string[] = [];

  let searchFrom = 0;
  let streamsInspected = 0;
  const MAX_STREAMS = 40;

  while (streamsInspected < MAX_STREAMS) {
    const streamIdx = latin.indexOf("stream", searchFrom);
    if (streamIdx === -1) break;
    let start = streamIdx + 6;
    if (latin[start] === "\r" && latin[start + 1] === "\n") start += 2;
    else if (latin[start] === "\n" || latin[start] === "\r") start += 1;

    const end = latin.indexOf("endstream", start);
    if (end === -1) break;
    searchFrom = end + 9;
    streamsInspected += 1;

    const rawSlice = buffer.subarray(start, end);
    if (rawSlice.length === 0 || rawSlice.length > MAX_ATTACHMENT_BYTES) continue;

    let decoded = "";
    try {
      const inflated = zlib.inflateSync(rawSlice, { maxOutputLength: MAX_PDF_INFLATED_BYTES });
      decoded = inflated.toString("latin1");
    } catch {
      decoded = rawSlice.toString("latin1");
    }

    const extracted = extractPdfOperators(decoded);
    if (extracted.length > 0) {
      fragments.push(extracted.join(" "));
    }

    if (fragments.join("\n").length >= MAX_EXTRACTED_TEXT_CHARS) break;
  }

  return cleanExtractedText(fragments.join("\n"));
}

export function extractAttachmentText(
  buffer: Buffer,
  filename: string,
  mimeType: string,
): { text: string; truncated: boolean; kind: "pdf" | "text" } | null {
  if (buffer.length === 0 || buffer.length > MAX_ATTACHMENT_BYTES) {
    return null;
  }
  const mime = mimeType.trim().toLowerCase();
  const name = filename.trim().toLowerCase();
  if (mime === "application/pdf" || name.endsWith(".pdf")) {
    const text = extractTextFromPdfBuffer(buffer);
    return { text, truncated: text.length >= MAX_EXTRACTED_TEXT_CHARS, kind: "pdf" };
  }
  if (isReadableAttachment(filename, mimeType)) {
    const raw = buffer.toString("utf8");
    const cleaned = cleanExtractedText(raw);
    return { text: cleaned, truncated: raw.length > MAX_EXTRACTED_TEXT_CHARS, kind: "text" };
  }
  return null;
}
