import { describe, expect, it } from "vitest";
import { prose } from "@/lib/measure/prose";

describe("an example's caption takes what it captions with it", () => {
  it("drops a panel whose caption carries the example mark itself, and keeps what it said", () => {
    const read = prose(
      `<main><p>We publish one page a day on your own domain.</p>
       <aside><div><h2>One number tells you how findable you are.</h2>
       <p data-testid="panel-example">An example on example.com. It measures no site.</p></div></aside>
       <div data-demo><p>The whole loop, as a customer sees it.</p></div></main>`
    )!;
    expect(read.text).toBe("We publish one page a day on your own domain.");
    expect(read.examples).toContain("One number tells you how findable you are.");
    expect(read.examples).toContain("The whole loop, as a customer sees it.");
  });
});
