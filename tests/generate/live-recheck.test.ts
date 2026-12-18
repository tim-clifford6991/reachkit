// tests/generate/live-recheck.test.ts — SPEC §7: a live page written before the rival rules is read again from its own
// row, at 0¢, and a failing one has only its false claims removed in a new version, never taken down.
import "./env";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { RIVAL_SCOPE_VERSION, correctFailingPages, recheckLivePage, storedLivePage, type ClaimSpan, type StoredLivePage } from "../../src/lib/generate/live-recheck";

/** The two rows as production stored them on 2026-10-17. */
const STORED = JSON.parse(readFileSync(path.join(__dirname, "live-rival-pages-1485.json"), "utf8")) as {
  pages: { draftId: string; liveUrl: string; markdown: string; meta: Record<string, unknown> }[];
};
const [PROFOUND, AEO] = STORED.pages.map((row) => storedLivePage({ ...row, competitors: [] })!) as [StoredLivePage, StoredLivePage];

describe("the live pages, re-read from their rows", () => {
  it("profound-alternatives fails both: a reviewer's $99 beside Profound's own page, and a denial no source makes", () => {
    const failed = recheckLivePage(PROFOUND);
    expect(failed.map((failure) => failure.rule)).toEqual(["rival_claim", "rival_claim"]);
    expect(failed[0]!.detail).toMatchObject({ fault: "third_party" });
    expect(failed[0]!.detail).toHaveProperty("sentence", expect.stringContaining("Profound's entry package starts at $99"));
    // The FAQ alone is enough: "Profound and Otterly do not list a free tier".
    expect(recheckLivePage({ ...PROFOUND, markdown: "" })).toEqual([
      { rule: "rival_claim", detail: { rule: "rival_claim", kind: "negative", sentence: expect.stringContaining("do not list a free tier") } },
    ]);
  });

  it("the trial's prompts, stated as the product, fail its plan", () => {
    // Profound's pricing-page line was recorded before plans were: it names
    // no plan, so no sentence can state it truthfully.
    const sentence = "Profound runs [50 prompts run daily for 7 days](https://www.tryprofound.com/pricing).";
    expect(recheckLivePage({ ...PROFOUND, markdown: sentence, faq: [] })[0]?.detail).toMatchObject({ rule: "rival_claim", fault: "plan" });
  });

  it("a live page whose rival claims hold stays live", () => {
    expect(recheckLivePage(AEO)).toEqual([]);
  });

  it("a page the customer edited, or one the rules read when it was written, is not read again", () => {
    const row = STORED.pages[0]!;
    expect(storedLivePage({ ...row, meta: { ...row.meta, first_edited_at: "2026-10-15T09:00:00Z" }, competitors: [] })).toBeNull();
    expect(storedLivePage({ ...row, meta: { ...row.meta, rivalScope: RIVAL_SCOPE_VERSION }, competitors: [] })).toBeNull();
  });

  it("a failing page loses only its false sentences, in a new version; every heading, row and other sentence stays", async () => {
    const sent: ClaimSpan[][] = [];
    const outcome = await correctFailingPages({ now: new Date("2026-10-17T19:00:00Z"), deps: { livePages: async () => [PROFOUND, AEO], correct: async (_, spans) => (sent.push([...spans]), "corrected") } });
    expect(outcome).toEqual({ checked: 2, corrected: [{ liveUrl: "https://content.reachkit.app/profound-alternatives", outcome: "corrected" }] });
    const cut = (text: string, place: ClaimSpan["place"]) => sent[0]!.filter((span) => span.place === place).reduce((left, span) => left.split(span.text).join(""), text);
    const markdown = cut(PROFOUND.markdown, "body"), faq = PROFOUND.faq.map((pair) => ({ ...pair, answer: cut(pair.answer, "answer") }));
    expect(recheckLivePage({ ...PROFOUND, markdown, faq })).toEqual([]);
    const kept = (text: string) => text.split("\n").filter((line) => /^\s*#/.test(line) || /^\s*\|/.test(line)).map((line) => line.split("|")[1] ?? line);
    expect(kept(markdown)).toEqual(kept(PROFOUND.markdown));
    expect(faq.map((pair) => pair.question)).toEqual(PROFOUND.faq.map((pair) => pair.question));
    expect(sent[0]!.map((span) => span.text.trim().split(/(?<=[.!?])\s/).length)).toEqual(sent[0]!.map(() => 1));
  });
});
