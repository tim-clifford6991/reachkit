// tests/generate/rules/rival-claims.test.ts — SPEC §7: a rival's claim keeps its plan and its own page, on one panel of
// five kinds of business, so the reading is not one market's.
import "../env";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { CostContext } from "../../../src/lib/costs";
import type { ContextPack, PackClaim } from "../../../src/lib/generate/pipeline/pack";
import { admittedClaims, ownPagesFirst } from "../../../src/lib/generate/pipeline/claims";
import { askedOf, judged, linesOf, problemWith } from "../../../src/lib/fact-changes/rival";
import { comparisonTable } from "../../../src/lib/generate/pipeline/table";
import type { NamedRival } from "../../../src/lib/generate/rules/rivals";

const llm = vi.hoisted(() => vi.fn());
vi.mock("../../../src/lib/llm", () => ({ llm }));

const TODAY = new Date("2026-10-17T00:00:00Z");
const STORED = JSON.parse(
  readFileSync(path.join(__dirname, "../../../tests/fixtures/walk/pipeline-v2/listicle.pack.json"), "utf8")
) as ContextPack;

interface Case {
  kind: string;
  rival: NamedRival & { name: string };
  /** The rival's own pricing page, as it reads. */
  pricing: string;
  /** A claim it states of one plan, and that plan's name. */
  scoped: { quote: string; plan: string };
  /** A claim true of every plan. */
  whole: string;
  /** A third party's page about the rival. */
  review: { url: string; text: string; quote: string };
  /** A denial its own page makes. */
  denied: string;
}

const PANEL: Case[] = [
  {
    kind: "a local trade",
    rival: { domain: "swiftplumbing.example", name: "Swift Plumbing" },
    pricing: "Emergency call-out £95 per visit, any hour. New customer offer: first half hour of labour included. No call-out fee on weekday mornings. Gas safety checks for every boiler we fit.",
    scoped: { quote: "first half hour of labour included", plan: "New customer offer" },
    whole: "Gas safety checks for every boiler we fit.",
    review: { url: "https://reviews.example/swift-plumbing", text: "Swift Plumbing charges £60 an hour for most jobs in town according to our survey of local trades.", quote: "Swift Plumbing charges £60 an hour for most jobs in town" },
    denied: "No call-out fee on weekday mornings.",
  },
  {
    kind: "a shop",
    rival: { domain: "leafandloom.example", name: "Leaf & Loom" },
    pricing: "Monthly box £24 a month, four seasonal plants. Trial box: one plant shipped free for 14 days. Free delivery is not offered outside the mainland. Every plant is grown in our own nursery.",
    scoped: { quote: "one plant shipped free for 14 days", plan: "Trial box" },
    whole: "Every plant is grown in our own nursery.",
    review: { url: "https://giftguide.example/plant-boxes", text: "Leaf & Loom costs £19 a month and ships nationwide, our gift guide found after testing six boxes.", quote: "Leaf & Loom costs £19 a month and ships nationwide" },
    denied: "Free delivery is not offered outside the mainland.",
  },
  {
    kind: "a firm",
    rival: { domain: "ledgerpartners.example", name: "Ledger Partners" },
    pricing: "Starter bookkeeping £150 a month, up to 50 transactions. Growth £400 a month, payroll for ten staff. Every client has a named accountant. We do not take on audit work.",
    scoped: { quote: "payroll for ten staff", plan: "Growth" },
    whole: "Every client has a named accountant.",
    review: { url: "https://firms.example/ledger-partners", text: "Ledger Partners bills from £99 a month for sole traders, a directory listing of accountants says.", quote: "Ledger Partners bills from £99 a month for sole traders" },
    denied: "We do not take on audit work.",
  },
  {
    kind: "software",
    rival: { domain: "tracklight.example", name: "Tracklight" },
    pricing: "Free trial: 50 prompts run daily for 7 days across three answer engines. Enterprise covers nine answer engines and custom prompt volume. Every plan exports reports to CSV. No credit card is needed for the trial.",
    scoped: { quote: "50 prompts run daily for 7 days across three answer engines", plan: "Free trial" },
    whole: "Every plan exports reports to CSV.",
    review: { url: "https://listicle.example/tracklight-alternatives", text: "Tracklight's entry-level package starts at $99/month, according to third-party reviewers we read.", quote: "Tracklight's entry-level package starts at $99/month" },
    denied: "No credit card is needed for the trial.",
  },
  {
    kind: "a creator",
    rival: { domain: "studionova.example", name: "Studio Nova" },
    pricing: "Pro membership $12 a month, every course and live critiques. Free plan: three lessons a week. All lessons are recorded in 4K. Downloads are not available on the free plan.",
    scoped: { quote: "every course and live critiques", plan: "Pro membership" },
    whole: "All lessons are recorded in 4K.",
    review: { url: "https://creators.example/studio-nova", text: "Studio Nova charges $20 a month for its courses, a creator round-up reported this spring.", quote: "Studio Nova charges $20 a month for its courses" },
    denied: "Downloads are not available on the free plan.",
  },
];

const pricingUrl = (c: Case): string => `https://${c.rival.domain}/pricing`;

/** What the claims call returned for the rival's page and the review. */
function research(c: Case) {
  const pages = [
    { url: pricingUrl(c), title: c.rival.name, text: c.pricing, readAt: TODAY.toISOString(), kind: "rival_pricing" as const, product: c.rival.domain },
    { url: c.review.url, title: "Review", text: c.review.text, readAt: TODAY.toISOString(), kind: "top_result" as const },
  ];
  return admittedClaims(
    [
      { page: 1, quote: c.scoped.quote, year: null, about: "product", plan: c.scoped.plan, rival: null },
      { page: 1, quote: c.whole, year: null, about: "product", plan: null, rival: null },
      { page: 1, quote: c.denied, year: null, about: "product", plan: null, rival: null },
      { page: 2, quote: c.review.quote, year: null, about: "other", plan: null, rival: c.rival.domain },
    ],
    pages,
    TODAY,
    [c.rival.domain]
  );
}

const factsOf = (c: Case) => ownPagesFirst(research(c)).map((fact) => ({ ...fact, readAt: fact.readAt.toISOString() }));

describe.each(PANEL)("rival claims for $kind", (c) => {
  it("keeps each claim with the plan its own page names, and a rival's own page outranks a third party's", () => {
    const read = research(c);
    expect(read.find((fact) => fact.passage === c.scoped.quote)).toMatchObject({ product: c.rival.domain, plan: c.scoped.plan, url: pricingUrl(c) });
    expect(read.find((fact) => fact.passage === c.whole)).toMatchObject({ plan: null });
    // A plan the page does not name is no plan anyone can check.
    const page = { url: pricingUrl(c), title: c.rival.name, text: c.pricing, readAt: TODAY.toISOString(), kind: "rival_pricing" as const, product: c.rival.domain };
    expect(admittedClaims([{ page: 1, quote: c.whole, year: null, about: "product", plan: "Platinum", rival: null }], [page], TODAY)).toEqual([]);
    expect(read.find((fact) => fact.url === c.review.url)).toMatchObject({ about: c.rival.domain });
    // Its own page was read, so the review's claim about it is not kept.
    expect(ownPagesFirst(read).some((fact) => fact.url === c.review.url)).toBe(false);
    // Where its own page yielded nothing, its price is left out too.
    expect(ownPagesFirst(read.filter((fact) => fact.product === undefined))).toEqual([]);
    // Beyond its price and plans, what the review says of it stays beside its own claims.
    const said = (passage: string) => ({ ...read.find((fact) => fact.url === c.review.url)!, passage });
    expect(ownPagesFirst([...read, said(`${c.rival.name} was the easiest of the options to set up.`)])).toHaveLength(read.length);
    expect(ownPagesFirst([...read, said(`${c.rival.name}'s ${c.scoped.plan} was the easiest to set up.`)])).toHaveLength(read.length - 1);
  });

  it("the table names the tier a rival's cell shows", () => {
    const claims: PackClaim[] = factsOf(c).map((fact) => ({ ...fact, title: c.rival.name }));
    const other: PackClaim = { passage: "Weekly reports for every client.", url: "https://other.example/features", title: "Other", readAt: TODAY.toISOString(), kind: "rival_features", product: "other.example", plan: null };
    const table = comparisonTable({ ...STORED, claims: [...claims, other], products: [{ domain: c.rival.domain, pages: [] }, { domain: "other.example", pages: [] }] }, 2);
    const row = table!.markdown.split("\n").find((line) => line.includes(c.rival.domain) || line.includes(c.rival.name))!;
    // What it does is the claim true of every plan, not the trial's.
    expect(row).toContain(c.whole);
    expect(row).not.toContain(c.scoped.quote);
    const only = comparisonTable({ ...STORED, claims: [...claims.filter((each) => each.passage === c.scoped.quote), other], products: [{ domain: c.rival.domain, pages: [] }, { domain: "other.example", pages: [] }] }, 2);
    expect(only!.markdown).toContain(`${c.scoped.plan}: [${c.scoped.quote}]`);
  });
});

it("a competitor's new price goes live only on a clear yes: a no, a doubt and every kind of missing answer leave the page as it is", async () => {
  const theirs = "Starter costs £19 a month.", body = "## Acme\n\nStarter is £15 a month.\n\nAn extra seat is £15 a month.\n\n## Our Shop\n\nWe charge £12 a month.";
  const lines = linesOf({ title: "", heading: null, description: null, faq: [], body }, (text) => text.includes("Acme"));
  const done = judged(lines, [{ i: 1, verdict: "changed", old: "£15", new: "£19", quote: "Starter costs £19 a month" }], theirs);
  if ("held" in done) throw new Error(done.held);
  // The line it was named on alone, and the price it left is there for the second read to see.
  const asked = askedOf("Our Shop", "Acme", theirs, done);
  expect(asked.changes).toEqual([{ before: "## Acme\nStarter is £15 a month.", after: "## Acme\nStarter is £19 a month." }]);
  expect(asked.rest).toEqual(["## Acme", "## Acme\nAn extra seat is £15 a month.", "## Our Shop\nWe charge £12 a month."]);
  const says = async (answer: unknown) => (llm.mockReset().mockImplementation(async () => answer), problemWith({} as CostContext, asked));
  expect(await says({ kind: "measured", value: { right: true, problem: "" } })).toBeNull();
  for (const answer of [{ kind: "measured", value: { right: false, problem: "" } }, { kind: "measured", value: { right: true, problem: "billed yearly" } }, { kind: "unmeasured", because: "timeout" }]) expect(await says(answer)).toEqual(expect.any(String));
  llm.mockReset().mockRejectedValue(new Error("down"));
  expect(await problemWith({} as CostContext, asked)).toEqual(expect.any(String));
});
