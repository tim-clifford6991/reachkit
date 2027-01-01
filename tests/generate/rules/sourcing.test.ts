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
import { fitFactRead, newestReads } from "../../../src/lib/generate/pipeline/grounding";
import { checkRivalSource, sourceOf } from "../../../src/lib/generate/rules/rivals";
import { repairRecorded } from "../../../src/lib/generate/pipeline/repair";
import { stops } from "../../../src/lib/generate/record";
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

  it("a site fact is read only off its URL's newest read: a sentence an older read had is not quoted", () => {
    expect(newestReads([["https://a.example/", "Names a handful.", 17], ["https://a.example", "Mentions a few.", 24], ["https://a.example/", "", 25]].map(([url, text, day]) => ({ url: `${url}`, text: `${text}`, measuredAt: new Date(Date.UTC(2026, 8, Number(day))) }))).map((page) => page.text)).toEqual(["Mentions a few."]);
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

  it("a figure its source holds two lines from the link only warns; one no source of that rival holds stops the page", () => {
    const sources = [{ url: "https://rival.example/about", text: "400 teams work with us." }, { url: "https://acme.test/pricing", text: "Acme costs €49." }];
    const page = (figure: string) => `Rival.example ${figure}.\n\nIt is an older product.\n\nSee [their about page](https://rival.example/about).`;
    const held = checkRivalSource({ markdown: page("serves 400 teams"), rivals, sources }), invented = ["serves 900 teams", "costs €49", "starts at SEK199"].map((figure) => checkRivalSource({ markdown: page(figure), rivals, sources }));
    expect([held?.detail, stops(held!)]).toEqual([{ rule: "rival_claim", kind: "unlinked", figure: "400" }, false]);
    expect(invented.map((failure) => [failure?.detail, stops(failure!)])).toEqual(["900", "€49", "199"].map((figure) => [{ rule: "rival_claim", kind: "source", figure }, true]));
  });

  it("a small count no source of the rival gives that way stops the page; the one it gives only warns", () => {
    const sources = [{ url: "https://rival.example/pricing", text: "Tracks 4 engines. Free 7-day trial." }];
    const check = (n: number) => checkRivalSource({ markdown: `Rival.example tracks ${n} engines.`, rivals, sources })!;
    expect([7, 4].map((n) => [check(n).detail, stops(check(n))])).toEqual([[{ rule: "rival_claim", kind: "source", figure: "7" }, true], [{ rule: "rival_claim", kind: "unlinked", figure: "4" }, false]]);
  });

  describe("against what Otterly's own page says", () => {
    const sources = [{ url: "https://otterly.ai/pricing", text: "Lite €29 /month, 15 prompts, 4 of 12 engines. Pro €189 /month. Extra seats €39.50." }, { url: "https://peec.ai/pricing", text: "50 prompts" }, { url: "https://reachkit.app/pricing", text: "€49 a month" }];
    const judged = (markdown: string) => { const found = checkRivalSource({ markdown, rivals: ["otterly.ai"], sources }); return [found?.detail, found !== null && stops(found)]; };
    const row = (cells: string) => `| Tool | Price | Holds |\n|---|---|---|\n| Otterly | ${cells} |`;
    const stopped = (figure: string) => [{ rule: "rival_claim", kind: "source", figure }, true];

    it("every figure of a sentence or a row is judged, so a right first one hides no wrong one after it", () => {
      expect(["€29 | €49", "€29 | 7 engines", "€29 | 50 prompts"].map((cells) => judged(row(cells)))).toEqual(["€49", "7", "50"].map(stopped));
      expect(judged("Otterly's €189 plan has 7 engines.")).toEqual(stopped("7"));
      expect(judged(row("€29 | 15 prompts"))).toEqual([{ rule: "rival_claim", kind: "unlinked", figure: "€29" }, false]);
    });

    it("a figure belongs to whoever it is said of: the business's own facts hold its own beside a rival's, in either order", () => {
      const own = { businessName: "ReachKit", domain: "reachkit.app", facts: ["ReachKit is €49 a month."] };
      const beside = (markdown: string) => { const found = checkRivalSource({ markdown, rivals: ["otterly.ai"], sources: sources.slice(0, 1), own }); return [found?.detail, found !== null && stops(found)]; };
      const warned = [{ rule: "rival_claim", kind: "unlinked", figure: "29" }, false];
      const kept = ["Otterly costs EUR 29 a month and ReachKit costs EUR 49.", "ReachKit costs EUR 49 and Otterly costs EUR 29 a month.", "At EUR 49, ReachKit costs more than Otterly at EUR 29.", "ReachKit (EUR 49 a month) costs more than Otterly (EUR 29 a month)."];
      expect(kept.map((text) => [text, ...beside(text)])).toEqual(kept.map((text) => [text, ...warned]));
      const wrong: [string, string][] = [["Otterly costs €49 and ReachKit costs €29.", "€49"], ["ReachKit costs €29 and Otterly costs €49.", "€29"], ["ReachKit costs €59 and Otterly costs €29.", "€59"], ["Otterly, unlike ReachKit, costs €49.", "€49"], ["ReachKit and Otterly both cost €49.", "€49"], ["ReachKit checks 7 engines and Otterly 7.", "7"], [row("€49"), "€49"], [row("€29 | €49"), "€49"],
        ["Unlike ReachKit, €49 is what Otterly costs.", "€49"], [row("€29 | ReachKit does more | €49"), "€49"], [row("€29 | ReachKit does more. | €49"), "€49"],
        [row("€29 | 15 prompts |\n| ReachKit | €49 | Otterly is €49"), "€49"], ["For €49, you get more than ReachKit offers: Otterly tracks 15 prompts.", "€49"]];
      expect(wrong.map(([text]) => [text, ...beside(text)])).toEqual(wrong.map(([text, figure]) => [text, ...stopped(figure)]));
      expect(beside("| Tool | Price | Compared with Otterly |\n|---|---|---|\n| ReachKit | €49 | Writes pages, Otterly tracks |\n| Otterly | [€29](https://otterly.ai/pricing) | 15 prompts |")).toEqual([undefined, false]);
      const brief = { facts: own.facts, queries: [] }, repaired = repairRecorded("Both tools are sold by the month.\n\nReachKit costs €49 and Otterly costs €29 a month.", ["rival_claim"], { brief, sources: sources.slice(0, 1), rivals: ["otterly.ai"], domain: own.domain });
      expect(repaired.markdown).toContain("ReachKit costs €49 and Otterly costs [€29](https://otterly.ai/pricing) a month.");
    });

    it("a price is held only by a price, and no figure by the start of a longer one", () => {
      expect(["Otterly costs €15 a month.", "Otterly costs $29 a month.", "Otterly costs €39 a month."].map(judged)).toEqual(["€15", "$29", "€39"].map(stopped));
      expect([sourceOf("€39", "costs €39 a month", sources), sourceOf("€39.50", "costs €39.50 a month", sources)]).toEqual([null, sources[0]!.url]);
    });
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
