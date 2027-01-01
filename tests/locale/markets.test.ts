// SPEC §6, D66: the market a site declares for the address it was asked for
// chooses the locale, and the other markets it declares are counted. The
// home documents are synthetic pages, each holding what its case needs.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { marketsServed, readLocale } from "@/lib/locale/read";
import type { Locale } from "@/lib/locale/locales";

const home = (name: string): string => readFileSync(path.join(__dirname, "fixtures/homes", `${name}.html`), "utf8");
const ENGLISH = `<p>${"We run the buses and you get the best fares for your trip with our app and from our team. ".repeat(4)}</p>`;

describe("the market declared for the address asked for chooses the locale", () => {
  it("a .de site is Germany in German, whether its page is served in German or in English", () => {
    expect(readLocale({ domain: "example.de", html: home("de-48-alternates") })).toEqual({ locale: { country: "DE", language: "de" }, fellBack: null });
    const english = home("de-48-alternates").replace('lang="de"', 'lang="en"').replace(/<body[\s\S]*<\/body>/, `<body>${ENGLISH}</body>`);
    expect(readLocale({ domain: "example.de", html: english })).toEqual({ locale: { country: "DE", language: "de" }, fellBack: null });
  });
});

describe("the other markets a home page says its site serves", () => {
  const served = (domain: string, html: string, measured: Locale): number => marketsServed({ domain, html, measured }).length;

  it("counts every hreflang value but x-default and the measured one", () => {
    expect(served("example.de", home("de-48-alternates"), { country: "DE", language: "de" })).toBe(48);
    expect(marketsServed({ domain: "example.de", html: home("de-48-alternates"), measured: { country: "DE", language: "de" } })).toContain("en");
    expect(served("example.de", home("de-2-alternates"), { country: "DE", language: "de" })).toBe(2);
  });
});
