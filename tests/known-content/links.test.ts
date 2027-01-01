// SPEC §7 (2026-09-20, #928) — "New pages link to known content where it
// helps the reader", and #928's own done-when for the link half: a
// candidate is never another site's page and never the page itself.
import { describe, expect, it } from "vitest";
import { KNOWN_CONTENT } from "@/lib/config/constants";
import { knownLinkTargets } from "@/lib/known-content/links";
import type { KnownPage } from "@/lib/known-content/store";

const DOMAIN = "acme.example";

function page(over: Partial<KnownPage> = {}): KnownPage {
  return {
    source: "reachkit",
    url: "https://acme.example/guides/retainers",
    title: "How to price a retainer",
    publishedAt: new Date("2026-08-01T00:00:00.000Z"),
    ...over,
  };
}

const about = { domain: DOMAIN, about: "how to price a retainer" };

describe("#928 — a link candidate is vetted, published and this site's own", () => {
  it("another site's page is never a candidate", () => {
    const elsewhere = page({ url: "https://somebody-else.example/pricing" });
    expect(knownLinkTargets([elsewhere], about)).toEqual([]);
  });

  it("a page does not link to itself", () => {
    const self = page();
    expect(knownLinkTargets([self], { ...about, selfUrl: "https://acme.example/guides/retainers/" })).toEqual([]);
  });

  it("a subdomain is this site's own — the hosted destination serves from one", () => {
    const hosted = page({ url: "https://content.acme.example/retainer-pricing" });
    expect(knownLinkTargets([hosted], about).map((link) => link.url)).toEqual([
      "https://content.acme.example/retainer-pricing",
    ]);
  });

  it("the page's own title is the link's words, and the nearest page comes first", () => {
    const far = page({ url: "https://acme.example/about", title: "About Northwind" });
    const near = page({ url: "https://acme.example/guides/retainers" });
    const links = knownLinkTargets([far, near], about);
    expect(links[0]).toEqual({
      url: "https://acme.example/guides/retainers",
      label: "How to price a retainer",
      source: "reachkit",
    });
  });

  it("the list is bounded, and one page is one link however many times the index holds it", () => {
    const many = Array.from({ length: KNOWN_CONTENT.LINKS_MAX + 4 }, (_, n) =>
      page({ url: `https://acme.example/guides/${n}`, title: `Pricing note ${n}` })
    );
    const twice = [...many, page({ url: "https://acme.example/guides/0/", title: "Pricing note 0" })];
    const links = knownLinkTargets(twice, about);
    expect(links).toHaveLength(KNOWN_CONTENT.LINKS_MAX);
    expect(new Set(links.map((link) => link.url)).size).toBe(links.length);
  });
});
