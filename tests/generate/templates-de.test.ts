// SPEC §6, owner D66 (issue 1311): a German site's page is written in German
// from the same templates — its banned title patterns and its own rules are
// German — and an English page is told what it was.
import "./env";
import { describe, expect, it } from "vitest";
import { TITLE } from "../../src/lib/config/constants";
import { titleFaults, type TitleRuleInputs } from "../../src/lib/generate/rules/title";
import { TEMPLATES, languageRules } from "../../src/lib/generate/templates";
import { languagePack } from "../../src/lib/locale/language";
import { LANGUAGES, type Language } from "../../src/lib/locale/locales";
import { CONTENT_TYPES } from "../../src/lib/opportunities/content-type";

const DESCRIPTION =
  "Fünf Bäckereien in Düsseldorf im Vergleich: Sortiment, Preise und Öffnungszeiten, mit den Seiten, von denen die Angaben stammen, verlinkt.";

const rule = (over: Partial<TitleRuleInputs> = {}): TitleRuleInputs => ({
  type: "listicle",
  terms: ["bäckerei düsseldorf"],
  rivals: ["Terbuyken", "Kamps"],
  follow: [],
  asks: false,
  places: ["Düsseldorf"],
  holds: "5 Bäckereien. Die Lieferung ins Büro ist kostenlos.\n5",
  year: 2026,
  titles: [],
  description: DESCRIPTION,
  language: "de",
  ...over,
});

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

describe("the title check on a German page (D51, in German)", () => {
  it("passes German titles", () => {
    expect(titleFaults("Die 5 besten Bäckereien in Düsseldorf für Familien", rule({ terms: ["bäckereien düsseldorf"] }))).toEqual([]);
    expect(titleFaults("Terbuyken vs. Kamps: 5 Brote im Preisvergleich", rule({ terms: ["terbuyken vs kamps"] }))).toEqual([]);
    expect(titleFaults("Was kostet eine Hochzeitstorte in Düsseldorf?", rule({ type: "qa", terms: ["was kostet eine hochzeitstorte"], asks: true }))).toEqual([]);
  });

  it("reads a German plural as its singular when it looks for the search term", () => {
    expect(titleFaults("Bäckereien in Düsseldorf: 5 Adressen für frisches Brot", rule({ type: "qa", terms: ["bäckerei düsseldorf"] }))).not.toContain("term");
  });

  it("stops a German banned pattern, and a word said twice", () => {
    expect(titleFaults("Der ultimative Ratgeber: Bäckerei Düsseldorf für Familien", rule({ type: "qa" }))).toContain("banned");
    expect(titleFaults("Bäckerei Düsseldorf: umfassend erklärt für Familien", rule({ type: "qa" }))).toContain("banned");
    expect(titleFaults("Bäckerei Düsseldorf: die Bäckerei für Familien am Rhein", rule({ type: "qa" }))).toContain("banned");
  });

  it("counts the place or a word for free the pack holds as the specific, and a German question as a question", () => {
    const bare = rule({ type: "qa", rivals: [], places: [], terms: ["bäckerei rheinland"] });
    expect(titleFaults("Bäckerei im Rheinland am Sonntag geöffnet", bare)).toContain("specific");
    expect(titleFaults("Welche Bäckerei im Rheinland hat sonntags geöffnet", bare)).toContain("question");
    expect(titleFaults("Bäckerei im Rheinland: Lieferung kostenlos ins Büro", bare)).not.toContain("specific");
    expect(titleFaults("Bäckerei im Rheinland und warum Brot wichtig ist", bare)).toContain("banned");
  });

  it("keeps the English list for an English page", () => {
    expect(languagePack("en").title.banned).toEqual(TITLE.banned);
    expect(titleFaults("Bakery tips: umfassend guide for local families", rule({ language: "en", terms: ["bakery tips"], type: "qa" }))).not.toContain("banned");
  });
});
