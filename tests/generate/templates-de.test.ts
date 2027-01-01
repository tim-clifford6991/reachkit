// SPEC §6, owner D66 (issue 1311): a German site's page is written in German
// from the same templates — its banned title patterns and its own rules are
// German — and an English page is told what it was.
import "./env";
import { describe, expect, it } from "vitest";
import { TEMPLATES, languageRules } from "../../src/lib/generate/templates";
import { LANGUAGES, type Language } from "../../src/lib/locale/locales";
import { CONTENT_TYPES } from "../../src/lib/opportunities/content-type";

describe("German templates", () => {
  it("an English page gets no added rule", () => {
    expect(languageRules("en")).toEqual([]);
  });

  it("no template, in any language, asks the writer for a slug: the address is code's (issue 1545)", () => {
    for (const language of Object.keys(LANGUAGES) as Language[]) {
      const words = [
        ...languageRules(language),
        ...CONTENT_TYPES.map((type) => JSON.stringify(TEMPLATES[type])),
      ];
      for (const text of words) expect(text, language).not.toMatch(/\bslugs?\b/i);
    }
  });

  it("a German page is told to be German throughout", () => {
    const rules = languageRules("de").join(" ");
    expect(rules).toMatch(/whole page in German/);
    expect(rules).toMatch(/"Sie"/);
  });
});
