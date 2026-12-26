// The count a list page publishes is of the market's questions: a wider tracked question's answer enters neither side of it.
import "../env";
import { expect, it } from "vitest";
import { answerCounts } from "@/lib/generate/pipeline/answer-counts";

const report = (wider: number) => {
  const asked = [...Array.from({ length: 10 }, (_, i) => ({ id: `s${i}`, kind: "search", text: `coffee subscription ${i}` })), ...Array.from({ length: wider }, (_, i) => ({ id: `w${i}`, kind: "search", text: `stale coffee ${i}`, wider: true }))];
  const answers = asked.flatMap(({ id }) => ["chatgpt", "ai_mode"].map((engine) => ({ promptId: id, engine, run: 1, named: true, linked: false, ownUrls: [], rivals: ["ravecoffee.co.uk"] })));
  return { complete: true, domain: "pactcoffee.com", verdict: { measuredAt: new Date("2026-12-28T05:00:00Z") }, market: { kind: "unmeasured" }, rivals: { kind: "unmeasured" }, serps: [], aiAnswers: null, prompts: { siteName: "Pact", asked, asks: asked.length * 2, answers } } as unknown as Parameters<typeof answerCounts>[0];
};
const rows = [{ name: "Pact", domain: "pactcoffee.com", own: true }, { name: "Rave", domain: "ravecoffee.co.uk", own: false }] as unknown as Parameters<typeof answerCounts>[1]["rows"];
const laid = (wider: number) => answerCounts(report(wider), { rows, rivals: [], neverClaim: [], language: "en", list: true });

it("counts the same answers with and without wider questions in the pass", () => {
  expect(laid(0)).toContain("20 of 20");
  expect(laid(5)).toBe(laid(0));
});
