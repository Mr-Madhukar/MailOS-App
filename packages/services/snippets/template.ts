/**
 * Safe {{variable}} snippet interpolation engine.
 * Only allowlisted keys are replaced — no eval, no prototype lookup.
 */

export const SNIPPET_VARIABLES = [
  "firstName",
  "name",
  "email",
  "subject",
  "senderName",
] as const;

export type SnippetVariableKey = (typeof SNIPPET_VARIABLES)[number];
export type SnippetVariables = Partial<Record<SnippetVariableKey, string>>;

const PLACEHOLDER_RE = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

export function extractFirstName(fullNameOrEmail?: string): string {
  const cleaned = (fullNameOrEmail ?? "").trim();
  if (!cleaned) return "";
  if (cleaned.includes("@") && !cleaned.includes(" ")) {
    const local = cleaned.split("@")[0] ?? "";
    const first = local.split(/[._-]/)[0] ?? "";
    return first ? first.charAt(0).toUpperCase() + first.slice(1) : "";
  }
  return cleaned.split(/\s+/)[0] ?? "";
}

export function renderSnippetTemplate(body: string, vars: SnippetVariables = {}): string {
  const resolved: Record<SnippetVariableKey, string> = {
    firstName: vars.firstName?.trim() || extractFirstName(vars.name || vars.email),
    name: vars.name?.trim() || "",
    email: vars.email?.trim() || "",
    subject: vars.subject?.trim() || "",
    senderName: vars.senderName?.trim() || "",
  };

  return body.replace(PLACEHOLDER_RE, (fullMatch, key: string) => {
    if (Object.prototype.hasOwnProperty.call(resolved, key)) {
      const val = resolved[key as SnippetVariableKey];
      return val || fullMatch;
    }
    return fullMatch;
  });
}
