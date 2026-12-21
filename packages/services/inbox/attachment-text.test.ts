import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  extractAttachmentText,
  extractTextFromPdfBuffer,
  isReadableAttachment,
} from "./attachment-text";

describe("attachment text extractor", () => {
  it("identifies supported readable attachment formats", () => {
    expect(isReadableAttachment("invoice.pdf", "application/pdf")).toBe(true);
    expect(isReadableAttachment("notes.md", "text/markdown")).toBe(true);
    expect(isReadableAttachment("report.csv", "text/csv")).toBe(true);
    expect(isReadableAttachment("photo.png", "image/png")).toBe(false);
  });

  it("extracts plain text cleanly", () => {
    const buf = Buffer.from("Invoice #42\nTotal: $150.00\nDue: Jan 15", "utf8");
    const result = extractAttachmentText(buf, "invoice.txt", "text/plain");
    expect(result?.kind).toBe("text");
    expect(result?.text).toContain("Total: $150.00");
  });

  it("extracts text from FlateDecode PDF streams", () => {
    const pdfContentStream = "BT (Invoice #99 Total $250) Tj [(Due ) (2026-12-31)] TJ ET";
    const compressed = zlib.deflateSync(Buffer.from(pdfContentStream, "latin1"));
    const fakePdf = Buffer.concat([
      Buffer.from("%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode >>\nstream\n", "latin1"),
      compressed,
      Buffer.from("\nendstream\nendobj\n%%EOF", "latin1"),
    ]);

    const text = extractTextFromPdfBuffer(fakePdf);
    expect(text).toContain("Invoice #99 Total $250");
    expect(text).toContain("Due 2026-12-31");
  });

  it("rejects empty buffers", () => {
    expect(extractAttachmentText(Buffer.alloc(0), "empty.txt", "text/plain")).toBeNull();
  });
});
