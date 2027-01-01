// Two headings that are one question asked again, and a sentence that leans on the one before it.
import { expect, it } from "vitest";
import { alikeHeadings } from "../../../src/lib/generate/rules/headings";
import { leansBack } from "../../../src/lib/generate/rules/standalone";

it.each([
  ["Which tools help me understand where AI and search send buyers on a small budget?", "Which tools help me understand where AI and search send buyers without hiring an agency?", true],
  ["Which generative engine optimization tools work on a small budget?", "Which generative engine optimization tools suit a team of one?", true],
  ["What is generative engine optimization?", "How much do AI visibility tools cost?", false],
])("%s / %s: alike is %s", (one, other, alike) => {
  expect(alikeHeadings(one, other)).toBe(alike);
});

it("a sentence that opens on 'The same page says' leans on the one before it", () => {
  expect(leansBack("What does Peec AI track, and what does it cost?", "The same page says Peec AI tracks every mention of your brand.", "en")).toBe(true);
});
