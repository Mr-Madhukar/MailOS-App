import { describe, expect, it } from "vitest";
import { snippetShortcutSchema } from "./schemas";
import { extractFirstName, renderSnippetTemplate } from "./template";

describe("snippets template & validation", () => {
  it("extracts first names from full names and emails", () => {
    expect(extractFirstName("Rahul Sharma")).toBe("Rahul");
    expect(extractFirstName("rahul.sharma@acme.com")).toBe("Rahul");
    expect(extractFirstName("")).toBe("");
  });

  it("interpolates allowlisted variables safely", () => {
    const rendered = renderSnippetTemplate(
      "Hi {{firstName}}, regarding {{subject}} — {{constructor}} {{unknown}}",
      { name: "Priya Patel", subject: "Proposal" },
    );
    expect(rendered).toBe("Hi Priya, regarding Proposal — {{constructor}} {{unknown}}");
  });

  it("validates shortcut format strictly", () => {
    expect(snippetShortcutSchema.safeParse("intro-call").success).toBe(true);
    expect(snippetShortcutSchema.safeParse("bad space").success).toBe(false);
    expect(snippetShortcutSchema.safeParse("../etc").success).toBe(false);
    expect(snippetShortcutSchema.safeParse("").success).toBe(false);
  });
});
