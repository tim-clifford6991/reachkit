// tests/generate/rules/sourcing.test.ts — BUILD §8 hard rules 1 and 6.
//
// One promise, two checks: every figure a reader meets on the published
// page is one they can open a source for. The page's own fact is grounded
// in the customer's live page; a rival's figure links the public page it
// was read from. A number no fact holds is `traceable_numerals`'
// (`brief-rules.test.ts`).
import "../env";
import { describe, expect, it } from "vitest";
import { checkGrounding } from "../../../src/lib/generate/rules/grounding";
import { fitFactRead, newestReads, recordedOn } from "../../../src/lib/generate/pipeline/grounding";
import { checkRivalSource } from "../../../src/lib/generate/rules/rivals";
import { boundTopFit } from "../../../src/lib/opportunities/derive/fit";
import { GROUNDED, SOURCE_TEXT } from "../fixtures";

describe("§8 hard rule 1 — grounded in the customer's own live page", () => {
  it("a passage present word for word in the page passes", () => {
    expect(checkGrounding({ grounded: GROUNDED, sourceText: SOURCE_TEXT })).toBeNull();
  });

  it("no grounded fact at all passes: the page stands on research alone", () => {
    expect(checkGrounding({ grounded: null, sourceText: SOURCE_TEXT })).toBeNull();
  });

  it("a passage altered by one character fails — the promise is that it can still be read against", () => {
    const altered = { ...GROUNDED, passage: GROUNDED.passage.replace("25 seats", "26 seats") };
    expect(checkGrounding({ grounded: altered, sourceText: SOURCE_TEXT })).toEqual({ rule: "grounding" });
  });

  it("whitespace wrapped differently is not a different passage", () => {
    const wrapped = { ...GROUNDED, passage: GROUNDED.passage.replace(/ /g, "\n  ") };
    expect(checkGrounding({ grounded: wrapped, sourceText: SOURCE_TEXT })).toBeNull();
  });

  it("a passage found nowhere in the page fails — there is no fallback source", () => {
    const elsewhere = { ...GROUNDED, passage: "A fact the report holds and the page does not." };
    expect(checkGrounding({ grounded: elsewhere, sourceText: SOURCE_TEXT })).toEqual({
      rule: "grounding",
    });
  });

  it("a fit fact quoted from a page is one its read says: an offering's digest is on no page", () => {
    expect(["Acme; Plan projects; Track seats", GROUNDED.passage].map((text) => fitFactRead({ text, source: { kind: "page" as const, url: `${GROUNDED.url}/` } }, [{ fact: GROUNDED, sourceText: SOURCE_TEXT }])?.text ?? null)).toEqual([null, GROUNDED.passage]);
  });

  it("a fit fact its page does not say is stored as none, at the fit it was judged", () => {
    const page = { kind: "page" as const, url: GROUNDED.url };
    const judged = boundTopFit([0, 1].map((i) => ({ i, fit: 3, fact: i })), [0, 1], [{ query: "a" }, { query: "b" }], [{ about: "problem", text: "Not on the page.", source: page, unquoted: true }, { about: "problem", text: GROUNDED.passage, source: page }]);
    expect([0, 1].map((i) => [judged.get(i)?.fit, judged.get(i)?.fact?.text ?? null])).toEqual([[3, null], [3, GROUNDED.passage]]);
  });

  it("a site fact is read only off its URL's newest read: a sentence an older read had is not quoted", () => {
    expect(newestReads([["https://a.example/", "Names a handful.", 17], ["https://a.example", "Mentions a few.", 24], ["https://a.example/", "", 25]].map(([url, text, day]) => ({ url: `${url}`, text: `${text}`, measuredAt: new Date(Date.UTC(2026, 8, Number(day))) }))).map((page) => page.text)).toEqual(["Mentions a few."]);
  });
  it("a stopped row's passage is found on its own page after a re-read changed only its quotes and spacing; one gone is lost", () => {
    const at = { url: GROUNDED.url, readAt: GROUNDED.readAt }, today = [{ fact: { ...at, passage: "Other." }, sourceText: "Plans start at  €29 – \"no setup fee\". Other." }];
    const recorded = { ...at, passage: "Plans start at €29 - “no setup fee”." };
    expect(recordedOn(recorded, today)).toEqual({ fact: { ...today[0]!.fact, passage: recorded.passage }, sourceText: today[0]!.sourceText });
    expect([{ ...recorded, passage: "Plans start at €39." }, { ...recorded, url: "https://elsewhere.example/" }].map((lost) => recordedOn(lost, today))).toEqual([undefined, undefined]);
  });
  it("an empty passage is not a fact", () => {
    expect(checkGrounding({ grounded: { ...GROUNDED, passage: "   " }, sourceText: SOURCE_TEXT })).toEqual({
      rule: "grounding",
    });
  });
});

describe("§8 hard rule 6 — every rival claim links its public source", () => {
  const rivals = ["rival.example", "Northwind"];

  it("a rival figure with a link in the same sentence passes", () => {
    const markdown = "Rival.example serves 400 teams, per [their own page](https://rival.example/about).";
    expect(checkRivalSource({ markdown, rivals })).toBeNull();
  });

  it("the same figure with the link in the next sentence fails — one sourced figure must not legitimise an unsourced one", () => {
    const markdown =
      "Rival.example serves 400 teams. The number is on [their about page](https://rival.example/about).";
    const failure = checkRivalSource({ markdown, rivals });
    expect(failure?.rule).toBe("rival_claim");
    expect(failure?.detail).toEqual({ rule: "rival_claim", kind: "source", figure: "400" });
  });

  it("a rival named by its name, not its domain, is still a rival", () => {
    expect(checkRivalSource({ markdown: "Northwind charges 30% more.", rivals })?.rule).toBe(
      "rival_claim"
    );
  });

  it("a rival named without a figure passes — the rule is about metrics, not mentions", () => {
    expect(checkRivalSource({ markdown: "Northwind is the obvious alternative.", rivals })).toBeNull();
  });

  it("a figure with no rival in the sentence passes", () => {
    expect(checkRivalSource({ markdown: "There are 12 steps to setting this up.", rivals })).toBeNull();
  });

  it("a site with no recorded rivals has no rival claim to check", () => {
    expect(checkRivalSource({ markdown: "Northwind charges 30% more.", rivals: [] })).toBeNull();
  });
});
