// tests/generate/pipeline/table.test.ts — SPEC §7 (owner, D47; issue 1258):
// the listicle's comparison table is laid out by code from the pack.
//
// What a reader would notice if it broke: a rival whose page states no price
// vanishing from the comparison, or a cell that says a value is missing.
import "../env";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { packToday } from "../../../src/lib/fact-changes/correct";
import { mentionsOn } from "../../../src/lib/fact-changes/match";
import { answerCounts } from "../../../src/lib/generate/pipeline/answer-counts";
import { batteryBasis } from "../../../src/lib/generate/pipeline/battery";
import { buildPack, type ContextPack, type PackClaim } from "../../../src/lib/generate/pipeline/pack";
import { completeTables } from "../../../src/lib/generate/pipeline/sources";
import { comparisonTable, withOwnPrice, withTable, withTableSums } from "../../../src/lib/generate/pipeline/table";

import { opportunity, report as scanned, siteInputs } from "../fixtures";

/** The pack issue 1252's proof wrote its stopped listicle from: Meltwater's
 *  pricing page states no price and no feature page of its was read. */
const STORED = JSON.parse(
  readFileSync(path.join(__dirname, "../../../tests/fixtures/walk/pipeline-v2/listicle.pack.json"), "utf8")
) as ContextPack;

const claim = (product: string, kind: PackClaim["kind"], passage: string): PackClaim => ({
  product,
  kind,
  passage,
  url: `https://${product}/${kind === "rival_pricing" ? "pricing" : "features"}`,
  title: product,
  readAt: STORED.builtAt,
});

function packOf(claims: PackClaim[]): ContextPack {
  const domains = [...new Set(claims.map((each) => each.product!))];
  return { ...STORED, claims, products: domains.map((domain) => ({ domain, pages: [] })) };
}

describe("the writer names what buyers choose on, and code holds each value to its passage", () => {
  const cell = (option: string, value: string, url: string | null = null) => ({ option, value, url });
  const offering = { name: "Hinkel", features: ["Brotabo mit 4 Broten im Monat", "Jederzeit kündbar"], prices: ["24 € pro Monat"], uses: [], from: "https://hinkel.example/preise" };
  const claims = [claim("buesch.example", "rival_pricing", "Brotabo: 30 € pro Monat."), claim("buesch.example", "rival_features", "Das Abo bringt 6 Brote im Monat ins Haus.")];
  const pack = { ...packOf(claims), neverClaim: [], pair: "buesch.example", locale: { country: "DE", language: "de" as const }, business: { ...STORED.business, name: "Hinkel", domain: "hinkel.example" }, profile: { ...STORED.profile!, knowledge: { ...STORED.profile!.knowledge!, offerings: [offering] } } } as ContextPack;
  const asked = [
    { name: "Brote im Monat", per: "Brot", cells: [cell("Hinkel", "4 Brote"), cell("buesch.example", "6 Brote", claims[1]!.url)] },
    { name: "Kündigung", per: null, cells: [cell("Hinkel", "Jederzeit kündbar"), cell("buesch.example", "Jederzeit kündbar", claims[1]!.url)] },
  ];

  it("one competitor: side by side, with the sums, and a value its page does not state is left out", () => {
    const plain = { ...pack, claims: claims.map((each) => ({ ...each, plan: null })) };
    const table = comparisonTable({ ...plain, claims: [plain.claims[0]!, { ...plain.claims[1]!, kind: "rival_pricing" }] }, 1, asked)!;
    expect(table.markdown).toContain("| Kriterium | Hinkel | buesch.example |");
    expect(table.markdown).toMatch(/Kosten für 12 Monate \| \[288 € \(24 € × 12\)\].*\[360 € \(30 € × 12\)\]/);
    expect(table.markdown).toMatch(/Preis pro Brot \| \[6 € \(24 € ÷ 4\)\].*\[5 € \(30 € ÷ 6\)\]/);
    expect(table.markdown).not.toContain("Kündigung");
    const facts = withTableSums(plain, table).claims;
    expect(facts[0]!.sums).toEqual(["360 €", "5 €"]);
    expect(withTableSums(plain, table).worked).toEqual(["288 €", "6 €"]);
  });

  it("what a competitor does is the writer's short fact with its link, and its long sales sentence gives way beside the price and one other", () => {
    const sold = claim("buesch.example", "rival_features", "Wir backen jeden Morgen 6 Brote frisch im Steinofen, damit Ihre Familie den Tag mit dem besten Brot der Stadt beginnt."), does = { name: "Leistung", per: null, cells: [cell("buesch.example", "6 Brote jeden Morgen im Steinofen", sold.url)] };
    const laid = (...given: { name: string; per: string | null; cells: ReturnType<typeof cell>[] }[]) => comparisonTable({ ...pack, claims: [claims[0]!, sold] }, 1, given)!.markdown;
    expect(laid(does)).toContain(`| [6 Brote jeden Morgen im Steinofen](${sold.url}) |`);
    expect([laid(), laid(does), laid({ ...asked[0]!, per: null })].map((table) => table.includes("besten Brot"))).toEqual([true, false, false]);
  });

  it("a sentence may repeat the table's sums, and a changed price runs them again", () => {
    const site = siteInputs({ businessName: "Hinkel", domain: "hinkel.example" }), topic = opportunity({ type: "comparison_page", targetQuery: "hinkel vs büsch" });
    const { brief, pack: held } = batteryBasis({ pack: { ...pack, claims: claims.map((each) => ({ ...each, plan: null })) }, opportunity: topic, site, facts: [] });
    expect([brief.facts.includes("288 €"), brief.marketFacts[0]!.sums]).toEqual([true, ["360 €"]]);
    const change = { key: "p", kind: "price" as const, unit: "€", old: ["24"], was: "24 € pro Monat", now: "28 € pro Monat", url: offering.from, readAt: "2026-12-26" };
    const body = "| Kriterium | Hinkel |\n| --- | --- |\n| Kosten für 12 Monate | [288 € (24 € × 12)](https://hinkel.example/preise) |\n| Preis pro Brot | 6 € (24 € ÷ 4) |\n\nDas sind 288 € im Jahr. Ein Kranz kostet 1.288 €.";
    const swaps = mentionsOn({ title: "", heading: null, description: null, faq: [], body }, [change], { name: "Hinkel", domain: "hinkel.example", rivals: [] }, "de").map(({ text, fix }) => ({ from: text, to: (fix as { swap: string }).swap }));
    expect(swaps.map(({ to }) => to)).toEqual(["[336 € (28 € × 12)](https://hinkel.example/preise)", "7 € (28 € ÷ 4)", "Das sind 336 € im Jahr."]);
    expect((packToday({ ...held, worked: ["288 €", "6 €"] }, { facts: [], profile: null, site, opportunity: topic }, "de", swaps) as ContextPack).worked).toEqual(["336 €", "7 €"]);
  });
});

describe("a comparison with one competitor states the price the business itself repeats, and never another product's", () => {
  const offer = (name: string, page: string, ...prices: string[]) => ({ name, features: ["Writes pages for you"], prices, uses: [], from: `https://own.example${page}` });
  const packed = (offerings: ReturnType<typeof offer>[], ending = "none", rival = "rival") => {
    const profileOf = (held: typeof offerings) => ({ ...STORED.profile!, knowledge: { ...STORED.profile!.knowledge!, offerings: held } });
    const lasting = (text: string) => !text.includes(ending), { kind, passage, url, title, product } = claim("rival.example", "rival_features", "Tracks brand mentions in AI answers.");
    return buildPack({ type: "listicle", opportunity: opportunity({ targetQuery: `own vs ${rival}`, title: `own vs ${rival}` }), site: siteInputs({ businessName: "Own", domain: "own.example", rivals: ["rival.example"] }), category: "", byline: null, voice: null, profile: profileOf(offerings.map((each) => ({ ...each, prices: each.prices.filter(lasting) }))), offered: profileOf(offerings), lasting, facts: [], research: { facts: [{ kind, passage, url, title, product: product!, readAt: new Date(STORED.builtAt) }], products: [{ domain: "rival.example", name: rival, pages: [url] }] }, report: scanned(), sitePages: [], links: [], now: new Date(STORED.builtAt) });
  };
  const own = (...given: Parameters<typeof packed>) => /^\| Pricing \| (.*) \| We didn’t find this \|$/m.exec(comparisonTable(packed(...given), 1)!.markdown)?.[1] ?? null;
  const site = offer("Your website", "/website-setup", "€29 a month"), plan = offer("The Founding 20", "/pricing", "€49 a month");
  const evening = [offer("Get Found Launch", "/how-it-works", "€49 a month", "Standard price €79"), offer("Founding Launch", "/", "€49 a month"), offer("One Plan", "/pricing", "€49 a month", "Standard price €79"), offer("Pages", "/pricing", "€49 a month"), offer("Setup call", "/", "Included with €49 a month plan"), offer("First page", "/", "Free")];

  it.each([
    ["the website add-on is read before the plan", own([site, plan]), null],
    ["the plan's price is held back as ending", own([offer("Own", "/pricing", "€49 a month"), site], "€49"), null],
    ["a one-off is listed first", own([offer("Setup call", "/", "€299 one-off"), plan]), null],
    ["the plan gives its yearly price first", own([offer("Pro plan", "/pricing", "€490 a year", "€49 a month")]), "Pro plan: [€49 a month](https://own.example/pricing)"],
    ["the plan gives a standard price first", own([offer("The Founding 20", "/pricing", "€79", "€49 a month")]), "The Founding 20: [€49 a month](https://own.example/pricing)"],
    ["a free tool stands beside the plan", own([offer("Own checker", "/tools", "Free"), plan]), "The Founding 20: [€49 a month](https://own.example/pricing)"],
    ["the evening of 1 January, the add-on beside it", own([site, ...evening]), "[€49 a month](https://own.example/pricing)"],
    ["the competitor's name holds a word of the add-on's", own([site, ...evening], "none", "website grader"), "[€49 a month](https://own.example/pricing)"],
    ["the same evening, its price held back", own([site, ...evening], "€49"), null],
    ["a one-off is on more pages than the plan", own([offer("Call", "/", "€299 one-off"), offer("Setup", "/setup", "€299 one-off"), plan]), null],
    ["a plumber's one priced job", own([offer("Boiler service", "/prices", "£90")]), "Boiler service: [£90](https://own.example/prices)"],
  ])("%s", (_, got, want) => expect(got).toBe(want));

  it("a live page written without it gets its row and its dated line, once, and one that states it is left as it is", () => {
    const pack = packed([plan]), page = (table: string, text = "Both write.") => `## Side by side\n\nRead on.\n\n${table}\n\n${text}`;
    const live = page("| Compared on | Own | rival |\n| --- | --- | --- |\n| Who it fits | Shops | Banks |"), prices = ["€49 a month"];
    const row = "| Pricing | The Founding 20: [€49 a month](https://own.example/pricing) | We didn’t find this |", added = withOwnPrice(pack, live, prices)!;
    expect(added.markdown).toBe(live.replace("| Who", `${row}\n| Who`).replace("Banks |", "Banks |\n\nPrices last checked 4 October 2026."));
    expect(withOwnPrice(pack, added.markdown, prices)).toBeNull();
    expect(withOwnPrice(pack, live.replace("Both write.", "Own costs €49 a month."), prices)).toBeNull();
    const asks = live.replace("| Who", "| Pricing | Ask us | [€90 a month](https://rival.example/pricing) |\n| Who"), kept = row.replace("We didn’t find this", "[€90 a month](https://rival.example/pricing)");
    expect(withOwnPrice(pack, asks, prices)).toEqual({ markdown: asks.replace(/^\| Pricing .*$/m, kept), row: kept });
    expect(withOwnPrice({ ...pack, ownPrice: null }, live, prices)).toBeNull();
  });
});

describe("the table is laid out from the pack", () => {
  it("the stored pack that left ReachKit alone now keeps both rivals, and no cell says a value is missing", () => {
    const table = comparisonTable(STORED, 2);
    expect(table?.options).toEqual(["ReachKit", "AEO Engine", "Meltwater"]);
    const rows = table!.markdown.split("\n");
    // Meltwater's pricing page states no figure, only that its pricing is
    // tailored: it keeps its row with that (D56), and says what no page read
    // of it states.
    expect(rows[4]).toMatch(/\| \[Custom pricing\]\(https:\/\/[^)]*meltwater[^)]*\) \| We didn’t find this \|$/);
    expect(rows[3]).toContain("[30-60 Articles/Month");
    // The page pass has nothing to take out of it.
    expect(completeTables(table!.markdown)).toBe(table!.markdown);
  });

  it("a criterion every option states is a column; one most options lack leaves the table", () => {
    const table = comparisonTable(
      packOf([
        claim("a.example", "rival_pricing", "Plans start at €20 a month."),
        claim("a.example", "rival_features", "Tracks brand mentions in AI answers."),
        claim("b.example", "rival_features", "Weekly reports on AI visibility."),
        claim("c.example", "rival_features", "Monitors six AI engines."),
      ]),
      2
    );
    // Pricing: two of four state it — kept — so every option keeps its row.
    expect(table?.options).toHaveLength(4);
    const every = comparisonTable(
      packOf([
        claim("a.example", "rival_features", "Tracks brand mentions in AI answers."),
        claim("b.example", "rival_features", "Weekly reports on AI visibility."),
        claim("c.example", "rival_features", "Monitors six AI engines."),
        claim("c.example", "rival_pricing", "Trusted by 3000+ brands and agencies."),
      ]),
      2
    );
    // Only the business states a price: the criterion goes, the rivals stay.
    expect(every?.markdown.split("\n")[0]).toBe("| Option | What it does |");
    expect(every?.options).toHaveLength(4);
  });

  it("prices keep the currency each page states, side by side, and the table says so (D56)", () => {
    const table = comparisonTable(
      packOf([
        claim("a.example", "rival_pricing", "Trusted by 3000+ brands and agencies."),
        claim("a.example", "rival_pricing", "Plans start at $20 a month."),
        claim("a.example", "rival_features", "Tracks brand mentions in AI answers."),
        claim("b.example", "rival_pricing", "Pricing is tailored to each team; contact sales for a quote."),
        claim("b.example", "rival_features", "Weekly reports on AI visibility."),
      ]),
      2
    );
    const rows = table!.markdown.split("\n");
    expect(rows[0]).toBe("| Option | Pricing | What it does |");
    expect(rows[2]).toContain("€");
    expect(rows[3]).toContain("[from $20 a month](https://a.example/pricing)");
    // No figure on its pricing page, but it says how it prices: a cell.
    expect(rows[4]).toContain("[Custom pricing](https://b.example/pricing)");
    expect(table?.currencies).toBe("Prices are shown in the currency each vendor publishes; none is converted.");
    expect(completeTables(table!.markdown)).toBe(table!.markdown);
    // One currency needs no such line.
    expect(comparisonTable(STORED, 2)?.currencies).toBeNull();
  });

  it("a cell is a short value, and a price is its pricing page's (9f52fa66, 11-24)", () => {
    const at = (product: string, kind: PackClaim["kind"], passage: string, page: string): PackClaim => ({ ...claim(product, kind, passage), url: `https://${product}/${page}` });
    const markdown = comparisonTable(packOf([
      claim("peec.ai", "rival_pricing", "Starter $95 /mo Monthly For SEO and content managers getting started with AI Search visibility."),
      claim("peec.ai", "rival_features", "Peec AI tracks visibility, position and sentiment in AI search."),
      claim("tryanalyze.ai", "rival_pricing", "Plans from $99 a month."),
      claim("tryanalyze.ai", "rival_features", "Analyze AI tracks your brand across ChatGPT, Perplexity, Gemini, Claude, Copilot and Google AI Overviews, shows which prompts mention you, which sources AI engines cite, and more."),
      claim("tryprofound.com", "rival_pricing", "Enterprise: Profound retired its Starter and Growth plans in September 2026. The $399 and $499 prices no longer apply."),
      claim("tryprofound.com", "rival_features", "Profound monitors how AI answers describe a brand."),
      at("otterly.ai", "rival_pricing", "Otterly tracks all seven major AI search engines from $29/month.", "features"),
      claim("otterly.ai", "rival_pricing", "Lite €29 per month for 15 prompts."),
      claim("otterly.ai", "rival_features", "Otterly tracks brand mentions in AI search."),
    ]), 2)!.markdown;
    expect(markdown).toContain("[Starter, $95 a month](https://peec.ai/pricing)");
    expect(markdown).toContain("cite, and more.](https://tryanalyze.ai/features)");
    expect(markdown).not.toContain("…");
    expect(markdown).toContain("[Enterprise, price on request](https://tryprofound.com/pricing)");
    expect(markdown).toContain("[Lite, €29 a month for 15 prompts](https://otterly.ai/pricing)");
    expect(markdown).not.toContain("$29");
  });
  it("a price is read off a plan's card, and one known price keeps the column", () => {
    const priced = (passage: string) => comparisonTable(packOf([claim("a.example", "rival_pricing", passage), claim("a.example", "rival_features", "Boxes of bread each week."), claim("b.example", "rival_features", "Bread from one oven."), claim("c.example", "rival_features", "Rolls at the door.")]), 2)!.markdown;
    expect(priced("Lite €29 /month Save €52 For solo bakers 16 loaves")).toContain("[Lite, €29 a month]");
    expect(priced("Pro For a team €99 $99 /mo")).toContain("[$99 a month]");
    expect(priced("Starter $ 295 /month $300/month free credit 3,600 credits")).toContain("[Starter, $295 a month]");
    for (const unsure of ["Lite €29 /month Billed annually", "Lite €29 /month Excl. VAT"]) expect(priced(unsure)).not.toContain("€29");
  });

  it("fewer than two rivals with a fact is no comparison", () => {
    expect(comparisonTable(packOf([claim("a.example", "rival_features", "Tracks brand mentions in AI answers.")]), 2)).toBeNull();
    expect(comparisonTable({ ...STORED, claims: [] }, 2)).toBeNull();
  });
});

describe("the table is dated (D52, issue 1267)", () => {
  it("holds the lowest published price each option charges the same way, in one currency and for the same time", () => {
    const priced = (...passages: string[]) => comparisonTable(packOf([...passages.map((passage) => claim("a.example", "rival_pricing", passage)), claim("a.example", "rival_features", "Boxes of bread each week."), claim("b.example", "rival_features", "Bread from one oven."), claim("c.example", "rival_features", "Rolls at the door.")]), 2)!.markdown;
    expect(priced("Team €89 per month.", "Lite €29 per month.", "Studio €49 per month.")).toContain("Lite, €29 a month");
    expect(priced("Prices start from €49 per month.", "Lite €29 per month.")).toContain("Lite, €29 a month");
    expect(priced("Team €89 per month.", "Lite $29 per month.", "Loaf €4 per visit.")).toContain("Team, €89 a month");
  });

  it("says when the prices were last checked: the day the oldest of its rivals' price pages was read, and nothing under a table without prices", () => {
    expect(comparisonTable(STORED, 2)?.checked).toBe("Prices last checked 4 October 2026.");
    const older: PackClaim = { ...claim("b.example", "rival_features", "Weekly reports on AI visibility."), readAt: "2026-09-28T09:00:00.000Z" };
    const table = comparisonTable(packOf([claim("a.example", "rival_features", "Tracks brand mentions in AI answers."), older]), 2);
    expect([table === null, table?.checked]).toEqual([false, null]);
  });
});

describe("the writer writes around it", () => {
  it("the built table stands under the section's opening paragraph, in place of any the writer put there", () => {
    const body = [
      "## What should you look for?",
      "Look at price.",
      "## How do the options compare at a glance?",
      "Three options are compared.",
      "| Option | Price |\n| --- | --- |\n| Meltwater | Not stated |",
      "Each differs in scope.",
      "## Which should you choose?",
      "It depends.",
    ].join("\n\n");
    const table = comparisonTable(STORED, 2)!.markdown;
    const out = withTable(body, "How do the options compare at a glance?", table);
    expect(out).toContain(`Three options are compared.\n\n${table}\n\nEach differs in scope.\n\n## Which should you choose?`);
    expect(out).not.toContain("Not stated");
    expect(out.startsWith("## What should you look for?\n\nLook at price.")).toBe(true);
  });
});

describe("the AI answers a list page counts under its table are of the market's questions, never of a wider tracked one", () => {
  const report = (wider: number, market = 10, unanswered = 0, named = true) => {
    const asked = [...Array.from({ length: market }, (_, i) => ({ id: `s${i}`, kind: "search", text: `coffee subscription ${i}` })), ...Array.from({ length: wider }, (_, i) => ({ id: `w${i}`, kind: "search", text: `stale coffee ${i}`, wider: true }))];
    const answers = asked.flatMap(({ id }) => ["chatgpt", "ai_mode"].map((engine) => ({ promptId: id, engine, run: 1, named, linked: false, ownUrls: [], rivals: ["ravecoffee.co.uk"] }))).slice(unanswered);
    return { complete: true, domain: "pactcoffee.com", verdict: { measuredAt: new Date("2026-12-28T05:00:00Z") }, market: { kind: "unmeasured" }, rivals: { kind: "unmeasured" }, serps: [], aiAnswers: null, prompts: { siteName: "Pact", asked, asks: asked.length * 2, answers } } as unknown as Parameters<typeof answerCounts>[0];
  };
  const rows = [{ name: "Pact", domain: "pactcoffee.com", own: true }, { name: "Rave", domain: "ravecoffee.co.uk", own: false }] as unknown as Parameters<typeof answerCounts>[1]["rows"];
  const laid = (...pass: Parameters<typeof report>) => answerCounts(report(...pass), { rows, rivals: [], neverClaim: [], language: "en" });

  it("counts the same answers with and without wider questions in the pass", () => {
    expect(laid(0)).toContain("20 of 20");
    expect(laid(5)).toBe(laid(0));
  });

  it("a full set's 7 market questions carry the block with two answers missing, stated as counts with the small-sample line; fewer, or none that names the business, lay no block", () => {
    const block = laid(5, 7, 2)!;
    expect(block).toContain("| Pact | 12 of 12 |");
    expect(block).toContain("a small sample");
    expect(block).not.toMatch(/%|per cent|most/i);
    expect([laid(5, 7, 3), laid(6, 5), laid(5, 7, 0, false)]).toEqual([null, null, null]);
  });
});
