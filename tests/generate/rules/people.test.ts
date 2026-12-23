// tests/generate/rules/people.test.ts — the verbatim testimonial half of `grounding`.
import "../env";
import { describe, expect, it } from "vitest";
import { checkUnsourcedTestimonial } from "../../../src/lib/generate/rules/people";

describe("§8 hard rule 2 — an unsourced testimonial fails whether or not it names a speaker", () => {
  it("an endorsement-shaped block naming nobody and linking nothing fails", () => {
    const markdown = "Our customers say it pays for itself in a month.";
    expect(checkUnsourcedTestimonial({ markdown })?.rule).toBe("grounding");
  });

  it("a review-shaped block with a link in the same block passes", () => {
    const markdown = "Reviews are collected on [an independent site](https://reviews.example/acme).";
    expect(checkUnsourcedTestimonial({ markdown })).toBeNull();
  });

  it("an unattributed block quote that is a remark still fails — a reported remark is a testimonial", () => {
    const markdown = "> It took about ten minutes to move everything across and nothing broke.";
    expect(checkUnsourcedTestimonial({ markdown })?.rule).toBe("grounding");
  });

  it("a page with no remark and no endorsement passes", () => {
    const markdown = "Count the people who need a seat, then read the plan that covers them.";
    expect(checkUnsourcedTestimonial({ markdown })).toBeNull();
  });
});

// Issue 1187: sentences that stopped a stored or evaluation draft and report
// nobody's opinion.
describe("words that are not a testimonial", () => {
  it.each([
    "You review each page before it goes live.",
    "## Where can I find reviews of the best SEO software?",
    "They measure visibility in the searches your customers actually run.",
    "Credentials you give us are encrypted.",
  ])("passes %j", (markdown) => {
    expect(checkUnsourcedTestimonial({ markdown })).toBeNull();
  });

  it("still fails what customers are said to say, with no link", () => {
    expect(checkUnsourcedTestimonial({ markdown: "Customers say it paid for itself in a month." })).toEqual({
      rule: "grounding", detail: { rule: "grounding", kind: "testimonial" },
    });
  });
});

// Issue 3351: the business's own passage, quoted word for word and linked as a whole, stopped a page.
it.each(["> [P](https://acme.example/how)", "> P [How it works](https://acme.example/how)"])("a handed passage quoted as %j passes", (shape) => {
  const markdown = shape.replace("P", "Acme writes each page from what your own site says.");
  const [handed, without] = [["Acme writes each page from what your own site says."], []].map((quotable) => checkUnsourcedTestimonial({ markdown, quotable }));
  expect([handed, without]).toEqual([null, { rule: "grounding", detail: { rule: "grounding", kind: "testimonial" } }]);
});
