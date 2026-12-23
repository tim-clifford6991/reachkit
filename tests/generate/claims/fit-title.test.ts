// tests/generate/claims/fit-title.test.ts — the fit check and the title rule.
//
// What a founder would notice if it broke: every comparison page they are
// owed stops on `fit_claim`, because the title the title rule makes name
// them ("ReachKit vs Seobility") is read as a claim of fit.
import "../env";
import { describe, expect, it } from "vitest";
import { brandSentences } from "../../../src/lib/generate/claims/fit";
import STOPPED from "../fixtures/fit-claim-stopped-2026-10.json";

const SITE = { businessName: "ReachKit", domain: "reachkit.app" };
const TITLE = "ReachKit vs Seobility";
const CLAIM = "ReachKit is the best local SEO software.";

describe("a title the title rule makes name the business is not a fit claim", () => {
  it("leaves the required title out, and still sends a body sentence that names the business", () => {
    expect(brandSentences({ ...SITE, title: TITLE, markdown: `Both tools audit pages.\n\n${CLAIM}`, titleOwed: true })).toEqual([CLAIM]);
  });

  it("the stopped drafts' flagged lines were their own links, and a line that is only a link is not read", () => {
    for (const draft of STOPPED.drafts) {
      const flagged = draft.rule_failures.flatMap((failure) => failure.detail.sentences);
      expect(draft.links.map((link) => link.label)).toEqual(expect.arrayContaining(flagged));
      const related = draft.links.map((link) => `- [${link.label}](${link.url})`).join("\n");
      expect(brandSentences({ ...SITE, title: draft.title, markdown: `${CLAIM}\n\n${related}` })).toEqual([CLAIM]);
    }
    expect(brandSentences({ ...SITE, title: "", markdown: `See [${CLAIM}](https://reachkit.app/) today.` })).toHaveLength(1);
  });

  it("still reads a title the title rule does not make name the business", () => {
    expect(brandSentences({ ...SITE, title: "ReachKit: the best local SEO software", markdown: CLAIM })).toEqual([
      "ReachKit: the best local SEO software",
      CLAIM,
    ]);
  });

  it("keeps an honest 'a rival is the better pick' sentence out of the fit check when the rival's facts are in the pack", () => {
    const said = "Otterly is the better pick than ReachKit if all you want is a low-cost daily check on a small prompt list.";
    const claims = [{ url: "https://otterly.ai/pricing", passage: "Lite €29, 16 prompts, daily", product: "Otterly.AI" }];
    expect(brandSentences({ ...SITE, title: "", markdown: `${said} ${CLAIM}`, language: "en", claims })).toEqual([CLAIM]);
    const tail = "Otterly is the better pick for monitoring only, while ReachKit also writes and publishes your pages.";
    expect(brandSentences({ ...SITE, title: "", markdown: tail, language: "en", claims })).toEqual([tail]);
  });
});
