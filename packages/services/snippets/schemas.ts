import { z } from "zod";

export const MAX_SNIPPETS_PER_USER = 100;

export const snippetShortcutSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9_-]{0,31}$/, {
    message: "Shortcut must be 1-32 lowercase letters, numbers, dashes, or underscores",
  });

export const snippetSchema = z.object({
  id: z.uuid(),
  shortcut: snippetShortcutSchema,
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(10_000),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const upsertSnippetInputSchema = z.object({
  id: z.uuid().optional(),
  shortcut: snippetShortcutSchema,
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(10_000),
});

export type SnippetDto = z.infer<typeof snippetSchema>;
export type UpsertSnippetInput = z.infer<typeof upsertSnippetInputSchema>;
