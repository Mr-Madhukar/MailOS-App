/**
 * Browser-safe smart reply tone constants and types (no server/cache imports).
 */
export const SMART_REPLY_TONES = [
  "default",
  "concise",
  "warm",
  "executive",
  "casual",
] as const;

export type SmartReplyTone = (typeof SMART_REPLY_TONES)[number];
