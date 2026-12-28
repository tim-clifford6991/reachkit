// Issue 2375: a page stopped by an unsupported fit claim drops the sentences the fit verdict named, at 0¢ and with no
// word written, and the whole battery reads it again. Only a sentence that is the whole short answer stays.
// On 0f95686d's stored row (11-04) and the October drafts stopped on fit_claim. Model doubled.
import "../env";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import row from "../fixtures/q4-0f95686d-2026-11.json";
import october from "../fixtures/fit-claim-stopped-2026-10.json";
import { FACTS, SITE_ID, fakeCost, memoryStore, opportunity } from "../fixtures";
import { setGenerateStore } from "../../stores";

const { llmMock, runSpy } = vi.hoisted(() => ({ llmMock: vi.fn(), runSpy: vi.fn() }));
vi.mock("@/lib/llm", () => ({ llm: llmMock }));
vi.mock("../../../src/lib/generate/rules", async (original) => {
  const actual = await original<typeof import("../../../src/lib/generate/rules")>();
  runSpy.mockImplementation(actual.runHardRules);
  return { ...actual, runHardRules: runSpy };
});

const { batteryBasis, blockInputs, checkPage } = await import("../../../src/lib/generate/pipeline/battery");
const { repairRecorded, withoutUnfit } = await import("../../../src/lib/generate/pipeline/repair");
const { answerBoxOf, missingBlock } = await import("../../../src/lib/generate/rules/blocks");
const { sentencesOf } = await import("../../../src/lib/generate/rules/text");
type ContextPack = import("../../../src/lib/generate/pipeline/pack").ContextPack;
type FitVerdict = import("../../../src/lib/generate/claims/fit").FitVerdict;

const BODY = readFileSync(new URL("../fixtures/stopped-0f95686d-2026-11.md", import.meta.url), "utf8");
const PACK = row.meta.pack as unknown as ContextPack;
const NAMED = (row.rule_failures.find((failure) => failure.rule === "fit_claim")!.detail as { sentences: string[] }).sentences;
const SITE = { businessName: "ReachKit", domain: "reachkit.app", doNotClaim: [], rivals: PACK.business.rivals ?? [] };
const BASIS = batteryBasis({ pack: PACK, opportunity: opportunity({ type: "comparison_page", targetQuery: PACK.target.searches[0]!, pageType: null }), site: SITE, facts: FACTS, grounding: FACTS[0]! });
const PAGE = { title: row.title, heading: row.title, description: row.meta.description, sections: row.meta.sections, faq: row.meta.faq };
const KEPT = { title: PAGE.title, blocks: blockInputs(BASIS, PAGE) };
const ANSWERED = "ReachKit costs €49 a month and adds up to 7 new or updated pages a week, so you see the gap and close it instead of watching it.";
const TAKEAWAYS = ["Tracking-only tools like Otterly and Peec AI show where you stand in AI answers but leave the fix to you.", "Pick a tool for your actual job: watching visibility, or getting found and fixing it."];

const texts = (markdown: string) => sentencesOf(markdown).map((sentence) => sentence.text);
const failedRules = (outcome: { passed: boolean; failed?: { rule: string }[] }) => (outcome.passed ? [] : outcome.failed!.map((failure) => failure.rule));
const check = (markdown: string, fit?: FitVerdict) => checkPage(fakeCost(), BASIS, PAGE, markdown, { siteId: SITE_ID, draftId: "0f95686d", ...(fit === undefined ? {} : { fit }) });

/** The fit check doubled: it names the sentences of `named` it is handed. Any other call fails the test. */
function fitAnswers(named: readonly string[]): void {
  llmMock.mockImplementation(async (_c: unknown, call: { site: string; input: { sentences: { index: number; sentence: string }[] } }) => {
    if (call.site !== "generate.fit_check") throw new Error(`no ${call.site} call is made`);
    return { kind: "measured", at: new Date(), value: { further: call.input.sentences.filter((each) => named.includes(each.sentence)).map((each) => ({ index: each.index, states: "a use", about: "", basis: "none", misled: "what_they_get", of: "business", instead: "" })) } };
  });
}

beforeEach(() => {
  llmMock.mockReset();
  runSpy.mockClear();
  setGenerateStore(memoryStore());
});
afterEach(() => setGenerateStore(null));

describe("the fit repair drops exactly the sentences the verdict named", () => {
  it("on 0f95686d's stored body, the two named sentences go and every other sentence stays as written", () => {
    const repaired = repairRecorded(BODY, ["fit_claim"], { brief: BASIS.brief, sources: [], fit: NAMED });
    expect(repaired.dropped).toEqual({ fit_claim: NAMED });
    expect(texts(repaired.markdown)).toEqual(texts(BODY).filter((text) => !NAMED.includes(text)));
    expect(missingBlock({ markdown: repaired.markdown, title: KEPT.title, blocks: { ...KEPT.blocks, length: null } })).toBe("faq");
  });

  it("the October drafts' verdicts named their links' labels, which the fit check no longer reads: no line is dropped", async () => {
    for (const draft of october.drafts) {
      const named = (draft.rule_failures[0]!.detail as { sentences: string[] }).sentences;
      const linked = draft.links.filter((link) => named.includes(link.label)).map((link) => `- [${link.label}](${link.url})`);
      const markdown = BODY.replace("## What does Profound offer?", `${linked.join("\n")}\n\n## What does Profound offer?`);
      const checked = await check(markdown, { state: "failed", sentences: named });
      expect(linked.every((line) => checked.markdown.includes(line))).toBe(true);
      expect(checked.repairs.find((repair) => repair.rule === "fit_claim")?.dropped).toBeUndefined();
    }
  });
});

describe("only the whole short answer is protected", () => {
  it("a named sentence in the short answer goes while another still answers, and fit_claim with it", async () => {
    expect(withoutUnfit(BODY, [ANSWERED]).dropped).toEqual([ANSWERED]);
    const checked = await check(BODY, { state: "failed", sentences: [ANSWERED] });
    expect(answerBoxOf(checked.markdown)).not.toContain(ANSWERED);
    expect(failedRules(checked.outcome)).not.toContain("fit_claim");
  });

  it("a named sentence goes even where the takeaways are left short: a short block is a warning", () => {
    expect(missingBlock({ markdown: withoutUnfit(BODY, TAKEAWAYS).markdown, ...KEPT })).toBe("takeaways");
  });
});

describe("the battery runs again after the drop, and no fit call is bought twice", () => {
  it("one fit call names the two sentences; the repaired page is read by every rule again with no model call", async () => {
    fitAnswers(NAMED);
    const checked = await check(BODY);
    expect(runSpy).toHaveBeenCalledTimes(2);
    expect(llmMock.mock.calls.map((call) => call[1].site)).toEqual(["generate.fit_check"]);
    const [first, again] = await Promise.all(runSpy.mock.results.map((result) => result.value as Promise<{ asked: string[] }>));
    expect(again!.asked).toEqual(first!.asked);
    expect(again!.asked).toEqual(expect.arrayContaining(["required_blocks", "fit_claim"]));
    expect(failedRules(checked.outcome)).not.toContain("fit_claim");
    expect(NAMED.some((sentence) => checked.markdown.includes(sentence))).toBe(false);
    // Recorded as the row's `meta.repairs` records it.
    expect(checked.repairs).toContainEqual({ rule: "fit_claim", cleared: true, dropped: NAMED });
  });
});

describe("a dropped sentence takes its paragraph, and a first paragraph its section (9f52fa66, 11-24)", () => {
  const DROPPED = ["Otterly is an AI search monitor with 40,000+ users.", "Slashdot users rate Otterly 4.5 stars and Profound 3.5 stars.", "Trackers start at €95 a month, about €46 more than ReachKit."];
  const ORPHANS = ["Its features page says it tracks all seven major AI search engines.", "Treat those as one site's user scores.", "Ours costs that much more and puts pages on your site."];
  const PAGE_ = `## What does Otterly offer, and what do its plans cost?\n\nOtterly sells three plans.\n\n${DROPPED[0]} ${ORPHANS[0]}\n\nOtterly's pricing page lists Lite at €29 a month.\n\n## How do the options compare at a glance?\n\nIndependent ratings vary as well. ${DROPPED[1]} ${ORPHANS[1]}\n\n## What does ReachKit offer?\n\n${DROPPED[2]} ${ORPHANS[2]}`;
  const repair = (markdown: string) => repairRecorded(markdown, ["fit_claim"], { brief: BASIS.brief, sources: [], fit: DROPPED, prose: { language: "en" } }).markdown;

  it("no sentence is left without the one before it, and no section without its first paragraph", () => {
    expect(repair(PAGE_).trim()).toBe("## What does Otterly offer, and what do its plans cost?\n\nOtterly sells three plans.\n\nOtterly's pricing page lists Lite at €29 a month.");
  });
});

// Live pages turned "up to 48" into "48" and a first payment into a full refund: the limit fell away between passage and page.
it("a sentence that goes further than its source is put right on any page type, in German too, and stops nothing", async () => {
  const pack = { ...PACK, type: "qa", locale: { country: "DE", language: "de" }, claims: [], facts: [{ ...PACK.facts[0]!, passage: "Die meisten Kuchen backen wir ohne Nüsse. Torten ab 80 Euro." }] } as ContextPack;
  const basis = batteryBasis({ pack, opportunity: opportunity({ pageType: "answer" }), site: { ...SITE, rivals: [] }, facts: FACTS, grounding: FACTS[0]! });
  const cake = "Der Zitronenkuchen ist ohne Nüsse.", price = "Torten kosten 80 Euro.", good = "Bestellungen nehmen wir werktags an.", invented = "Wir liefern in ganz Europa.";
  const instead: Record<string, string> = { [cake]: "Die meisten Kuchen sind ohne Nüsse.", [price]: "Torten kosten ab 80 Euro.", [invented]: "" };
  llmMock.mockImplementation(async (_c: unknown, call: { input: { sentences: { index: number; sentence: string }[] } }) => ({ kind: "measured", at: new Date(), value: { further: call.input.sentences.filter((each) => each.sentence in instead).map((each) => ({ index: each.index, states: "", about: "", basis: each.sentence === invented ? "none" : "wider", misled: "price", of: "business", instead: instead[each.sentence]! })) } }));
  const checked = await checkPage(fakeCost(), basis, { ...PAGE, sections: [], faq: [{ question: "Was kosten Torten?", answer: `${price} ${good}` }] }, `:::answer\n${cake} ${good}\n:::\n\n## Torten\n\n[Torten kosten 80 Euro](https://tann.example/torten). ${invented} ${good}`, { siteId: SITE_ID, draftId: "de" });
  expect(texts(checked.markdown)).toEqual(["Die meisten Kuchen sind ohne Nüsse.", good, "Torten", "Torten kosten ab 80 Euro.", good]);
  expect(checked.markdown).toContain("](https://tann.example/torten)");
  expect(checked.faq[0]!.answer).toBe(`Torten kosten ab 80 Euro. ${good}`);
  expect(failedRules(checked.outcome)).not.toContain("fit_claim");
});
