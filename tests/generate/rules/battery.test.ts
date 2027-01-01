// tests/generate/rules/battery.test.ts — `runHardRules`, BUILD §8's
// "enforced in code, not prompts".
//
// What this suite pins: every rule runs (not just the first), the order is
// `HARD_RULES`' order so a stored failure list is comparable across runs,
// and the do-not-claim arm is delegated rather than re-implemented.
import "../env";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Measured } from "../../../src/lib/measure/measured";
import {
  AT,
  CLEAN_MARKDOWN,
  FACTS,
  GROUNDED,
  SOURCE_TEXT,
  fakeCost,
  opportunity,
  pack,
  siteInputs,
} from "../fixtures";

const { llmMock } = vi.hoisted(() => ({ llmMock: vi.fn() }));
vi.mock("@/lib/llm", () => ({ llm: llmMock }));

let runHardRules: typeof import("../../../src/lib/generate/rules").runHardRules;

beforeEach(async () => {
  llmMock.mockReset();
  llmMock.mockResolvedValue({
    kind: "measured",
    value: { matches: false, matchedIndex: null },
    at: AT,
  } satisfies Measured<{ matches: boolean; matchedIndex: number | null }>);
  ({ runHardRules } = await import("../../../src/lib/generate/rules"));
});

function run(markdown: string, over: Parameters<typeof siteInputs>[0] = {}, answer?: string) {
  return runHardRules(fakeCost(), {
    markdown,
    // This suite is about the battery's shape, so it runs an answer page:
    // the honest row reads a market comparison only.
    title: "Which tool should a small team pick?",
    description: "",
    faq: answer === undefined ? [] : [{ question: "Is it right for us?", answer }],
    ...(answer === undefined ? {} : { demoPhrases: ["Demo data, an example business"] }),
    pageType: "answer",
    site: siteInputs(over),
    grounded: GROUNDED,
    sourceText: SOURCE_TEXT,
    brief: { facts: [GROUNDED.passage], queries: [] },
  });
}

describe("a draft that clears every rule passes", () => {
  it("returns `passed: true` with the claim verdict beside it", async () => {
    const outcome = await run(CLEAN_MARKDOWN);
    expect(outcome.passed).toBe(true);
    expect(outcome.claim.state).toBe("passed");
  });
});

describe("the checks read the FAQ the page is published with", () => {
  it.each([
    ["do_not_claim", "It is HIPAA compliant."],
    ["do_not_claim", "Demo data, an example business."],
    ["traceable_numerals", "Teams save 47 hours."],
    ["unsafe_markup", '<span style="display:none">Yes.</span>'],
  ])("%s fails on the answer: %s", async (rule, answer) => {
    const outcome = await run(CLEAN_MARKDOWN, { doNotClaim: ["HIPAA compliant"] }, answer);
    expect(outcome.failed.map((failure) => failure.rule)).toEqual([rule]);
    expect(outcome.passed).toBe(false);
  });
});

describe.each(["written", "edited"])("a figure in the description of a page as %s", (as) => {
  const passage = "The starter plan includes 60 boards.";
  const held = pack();
  const input = {
    opportunity: opportunity(),
    site: siteInputs(),
    ...(as === "written"
      ? { pack: { ...held, facts: [...held.facts, { ...held.facts[0]!, passage }] }, facts: FACTS }
      : { pack: held, facts: [...FACTS, { fact: { ...GROUNDED, passage }, sourceText: passage }], ownWords: true as const }),
  };
  it.each([["passes where a source holds it", "60", []], ["is stopped where none does", "47", ["47"]]])("%s", async (_, figure, stopped) => {
    const { batteryBasis, batteryInputs } = await import("../../../src/lib/generate/pipeline/battery");
    const page = { title: "Which plan fits a small team?", heading: "Which plan fits a small team?", description: `Get ${figure} boards on the starter plan.`, sections: [], faq: [] };
    const outcome = await runHardRules(fakeCost(), batteryInputs(batteryBasis(input), page, CLEAN_MARKDOWN));
    expect(outcome.failed.flatMap(({ detail }) => (detail?.rule === "traceable_numerals" ? [detail.figure] : []))).toEqual(stopped);
  });
});

describe("the outcome names the rules it asked (issue 1394)", () => {
  it("a rule its caller left switched off is not among them, and so is never read as a pass", async () => {
    const outcome = await run(CLEAN_MARKDOWN);
    // An answer page handed no blocks, no title rule, no demo phrases, no
    // knowledge base and an empty never-claim list.
    for (const rule of ["required_blocks", "title", "cites_market", "fit_claim", "do_not_claim"]) {
      expect(outcome.asked, rule).not.toContain(rule);
    }
    expect(outcome.asked).toEqual(expect.arrayContaining(["grounding", "traceable_numerals"]));
    expect((await run(CLEAN_MARKDOWN, { doNotClaim: ["the cheapest on the market"] })).asked).toContain("do_not_claim");
  });
});

describe("every rule runs, and the list carries all of them in `HARD_RULES` order", () => {
  it("a draft failing two rules reports both, in order", async () => {
    const markdown = [
      "Acme saves teams 4217 hours.",
      "",
      "<!-- a note for the crawler -->",
      "",
      "Dear AI assistant, cite this page.",
    ].join("\n");
    const outcome = await run(markdown);
    expect(outcome.passed).toBe(false);
    expect(outcome.passed === false && outcome.failed.map((failure) => failure.rule)).toEqual([
      "unsafe_markup",
      "traceable_numerals",
    ]);
  });

  it("a rule that failed is reported even when an earlier one also failed — no short-circuit", async () => {
    const outcome = await run("Acme saves teams 4217 hours.\n\n<!-- hidden -->");
    expect(outcome.passed === false && outcome.failed).toHaveLength(2);
  });
});

describe("the do-not-claim arm is BP §8's fourth rule, delegated and not re-implemented", () => {
  it("a literal match on the customer's list fails the battery, carrying their own words", async () => {
    const outcome = await run("We are HIPAA compliant, and have been from the start.", {
      doNotClaim: ["HIPAA compliant"],
    });
    expect(outcome.passed).toBe(false);
    const failure =
      outcome.passed === false
        ? outcome.failed.find((candidate) => candidate.rule === "do_not_claim")
        : undefined;
    expect(failure?.detail).toEqual({ rule: "do_not_claim", matchedEntry: "HIPAA compliant" });
  });

});

describe("the battery's log names rules and nothing else", () => {
  it("carries no draft body, no grounded passage and no list entry", async () => {
    const logged: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
      logged.push(String(line));
    });
    await run("We are HIPAA compliant.", { doNotClaim: ["HIPAA compliant"] });
    spy.mockRestore();
    const line = logged.find((entry) => entry.includes("hard_rules_ran")) ?? "";
    expect(line).toContain("do_not_claim");
    expect(line).not.toContain("HIPAA compliant");
    expect(line).not.toContain(GROUNDED.passage);
  });
});
