// tests/generate/pipeline/repair.test.ts — #1178: a page stopped by a
// mechanical rule is repaired in code, and the rule's own check then passes
// it; the next attempt is told which sentences broke which rule.
import "../env";
import { describe, expect, it } from "vitest";
import {
  checkInventedProvenance,
  checkTraceableNumerals,
  type BriefRuleInputs,
} from "../../../src/lib/generate/rules/brief";
import { fixNotes, onTopicFacts, repairRecorded, type RepairInputs } from "../../../src/lib/generate/pipeline/repair";
import { checkRivalScope } from "../../../src/lib/generate/rules/rivals";
import type { ContextPack } from "../../../src/lib/generate/pipeline/pack";
import { stillAsked } from "../../../src/lib/generate/claims/fit";

const BRIEF: BriefRuleInputs = {
  facts: ["Teams on the starter plan get 25 seats and unlimited projects for a flat monthly fee."],
  queries: ["best tools for small teams"],
};
const OPENING = "Pick the tool whose plan covers every person who opens it daily, then check the limits.";
const SOURCES = [{ url: "https://acme.test/pricing", text: "Acme is trusted by 1,200 teams across Europe." }];

describe("repairRecorded", () => {
  it("links a figure to the customer's page that states it, and drops one no page states", () => {
    const markdown = `${OPENING}\n\n## What decides it\n\nAcme serves 1,200 teams. It once won 47 awards. Seats matter most.`;
    const repaired = repairRecorded(markdown, ["traceable_numerals"], { brief: BRIEF, sources: SOURCES }).markdown;
    // Issue 1391: the link takes in the words the figure counts.
    expect(repaired).toContain("[1,200 teams](https://acme.test/pricing).");
    expect(repaired).not.toContain("47 awards");
    expect(repaired).toContain("Seats matter most.");
    expect(checkTraceableNumerals({ markdown: repaired, brief: BRIEF })).toBeNull();
  });

  it("drops a provenance sentence, keeping the rest of the page", () => {
    const markdown = `${OPENING} A case study proves it.\n\n## Why does this matter?\n\nSeats decide the price.`;
    const repaired = repairRecorded(markdown, ["nothing_invented"], { brief: BRIEF, sources: [] }).markdown;
    expect(repaired).toBe(`${OPENING}\n\n## Why does this matter?\n\nSeats decide the price.`);
    expect(checkInventedProvenance({ markdown: repaired, brief: BRIEF })).toBeNull();
  });

  it("links a rival's figure only to a page stating it as the sentence does, the rival's own first", () => {
    const sources = [{ url: "https://reachkit.app/compare/moz", text: "Moz shows 14 of 20 rows, is SOC 2 Type II, and costs 3 credits." }, { url: "https://otterly.ai/pricing", text: "Lite: 4 of 7 AI engines. SOC 2 Type II." }];
    sources.unshift({ url: "https://content.reachkit.app/otterly", text: "Otterly bills 3 credits a Claude answer." });
    const markdown = `${OPENING}\n\n## Otterly\n\nOtterly's Lite plan covers 4 of 7 AI engines. Otterly holds SOC 2 Type II. On Otterly each Claude answer counts as 3 credits.`;
    const repaired = repairRecorded(markdown, ["rival_claim"], { brief: BRIEF, sources, rivals: ["otterly.ai"], domain: "reachkit.app" }).markdown;
    expect(repaired).toContain("covers [4](https://otterly.ai/pricing) of 7 AI engines");
    expect(repaired).not.toContain("reachkit.app");
  });

  it("test 6 (6fa22c97): a stored €29 is linked to its pricing page, and a fit verdict naming the business heading drops only the sentence", () => {
    const sources = [{ url: "https://otterly.ai/pricing", text: "Lite €29 /month 16 prompts" }];
    const lead = repairRecorded("Profound, Peec AI and Otterly track AI answers, at prices from €29 a month.", ["rival_claim"], { brief: BRIEF, sources, rivals: ["otterly.ai", "profound.com"], domain: "reachkit.app" }).markdown;
    expect(lead).toContain("[€29](https://otterly.ai/pricing)");
    const heading = "Is ReachKit an Analyze AI alternative that writes pages?";
    const fit = repairRecorded(`${OPENING}\n\n## ${heading}\n\nReachKit sits in a different column. Seats matter most.`, ["fit_claim"], { brief: BRIEF, sources: [], fit: [heading, "ReachKit sits in a different column."] });
    expect(fit.markdown).toBe(`${OPENING}\n\n## ${heading}\n\nSeats matter most.`);
    expect(stillAsked({ state: "failed", sentences: ["How ReachKit Guarantees Page-One Rankings"] }, { title: "", markdown: "## How ReachKit Guarantees Page-One Rankings\n\nSeats matter most.", businessName: "ReachKit", domain: "reachkit.app" }).state).toBe("failed");
  });

  it("a price its company's own page does not state goes, from a row under its heading and from a section's opening sentence", () => {
    const rivalsNamed = [{ domain: "profound.com", name: "Profound" }, { domain: "peec.ai", name: "Peec AI" }];
    const marketFacts = [{ url: "https://www.profound.com/pricing", passage: "Starter $99 /month", product: "profound.com", kind: "rival_pricing" }, { url: "https://peec.ai/pricing", passage: "Starter €89 /month", product: "peec.ai", kind: "rival_pricing" }];
    const brief = { ...BRIEF, marketFacts };
    const markdown = `${OPENING}\n\n## Profound\n\n| Plan | Price |\n|---|---|\n| Growth | $495 a month |\n| Enterprise | Custom |\n\n## Peec AI\n\nPeec AI starts at €29 a month.\n\nThat makes it a fit for agencies. Peec AI tracks prompts across the main AI engines.`;
    const repaired = repairRecorded(markdown, ["rival_claim"], { brief, sources: [], rivals: ["profound.com", "peec.ai"], rivalsNamed, prose: { language: "en" } as RepairInputs["prose"] }).markdown;
    expect(checkRivalScope({ markdown, rivals: rivalsNamed, facts: marketFacts })).not.toBeNull();
    expect([repaired.includes("$495"), repaired.includes("€29"), repaired.includes("| Enterprise | Custom |"), repaired.includes("## Peec AI\n\nPeec AI tracks prompts")]).toEqual([false, false, true, true]);
    expect(checkRivalScope({ markdown: repaired, rivals: rivalsNamed, facts: marketFacts })).toBeNull();
  });

  it("test 6 (6fa22c97): the fact chosen for an Analyze AI page is never the /compare/semrush passage", () => {
    const semrush = { passage: "Site Audit checks hundreds of technical and on-page issues, and Semrush One advertises more than 140 technical and on-page checks.", url: "https://reachkit.app/compare/semrush", readAt: "" };
    const pack = { target: { question: "Analyze AI Alternatives that Write Pages", searches: ["analyze ai alternatives"] }, business: { category: "AI search visibility", market: null }, products: [{ domain: "profound.com" }, { domain: "otterly.ai" }], facts: [semrush] } as unknown as ContextPack;
    expect(onTopicFacts(pack)).toEqual([]);
  });
});

describe("fixNotes", () => {
  it("names the sentences that broke each rule", () => {
    const markdown = `${OPENING}\n\nIt once won 47 awards. Seats matter most.`;
    const failed = checkTraceableNumerals({ markdown, brief: BRIEF })!;
    expect(fixNotes(markdown, [failed, { rule: "unsafe_markup" }], BRIEF)).toEqual([
      { rule: "traceable_numerals", sentences: ["It once won 47 awards."] },
      { rule: "unsafe_markup", sentences: [] },
    ]);
  });
});
