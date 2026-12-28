// tests/site-profile/purpose.test.ts — issue #577
//
// What a customer sees of this module: every page in their inventory
// carries one of SPEC.md §2's eight purposes, the one their own address
// says, and the chips on the setup card count pages that really are what
// the chip claims.
import "../generate/env.ts";
import { describe, expect, it } from "vitest";
import type { CostContext } from "@/lib/costs";
import { decodeBody } from "@/lib/egress/charset";
import { isOurPage } from "@/lib/known-content/ours";
import type { BoundedReader } from "@/lib/site-profile/crawl-reader";
import { sitemapUrls } from "@/lib/site-profile/crawl-sitemaps";
import { derivePurpose } from "@/lib/site-profile/purpose";
import { dedupeKey } from "@/lib/site-profile/crawl-address";
import { PAGE_PURPOSES, type PagePurpose } from "@/lib/site-profile/types";

const purposeOf = (url: string, title = "", h1 = ""): PagePurpose =>
  derivePurpose({ url, title, h1 });

describe("derivePurpose", () => {
  it("reads the purpose off the page's own address", () => {
    expect(purposeOf("https://example.com/pricing")).toBe("pricing");
    expect(purposeOf("https://example.com/plans/")).toBe("pricing");
    expect(purposeOf("https://example.com/about-us")).toBe("about");
    expect(purposeOf("https://example.com/features/reporting")).toBe("features");
    expect(purposeOf("https://example.com/products/terminal")).toBe("product");
    expect(purposeOf("https://example.com/blog/how-we-price")).toBe("blog");
    expect(purposeOf("https://example.com/contact")).toBe("contact");
    expect(purposeOf("https://example.com/legal/privacy.html")).toBe("legal");
  });

  it("reads what a bakery and a law firm sell as pages, and their legal pages as legal", () => {
    for (const path of ["collections/cookies", "menu/cookies", "cookies/chocolate-chip", "practice-areas/privacy", "services/data-protection", "rechtsgebiete/datenschutz"]) {
      expect(purposeOf(`https://example.com/${path}`, "Datenschutz"), path).not.toBe("legal");
    }
    for (const path of ["cookies", "privacy", "en/privacy", "de-de/datenschutz", "legal/cookies", "about/privacy", "pages/privacy", "service/datenschutz", "policies/privacy-policy", "shop/agb", "legal/pricing-terms"]) {
      expect(purposeOf(`https://example.com/${path}`), path).toBe("legal");
    }
  });

  it("lets the address outrank a marketing heading", () => {
    // A features page whose h1 opens "Pricing that scales" is a features
    // page: cross-linking that filed it as `pricing` would link a draft's
    // "see our pricing" at the wrong page.
    expect(purposeOf("https://example.com/features", "Pricing that scales", "Pricing that scales")).toBe(
      "features"
    );
    // A post about pricing is a post.
    expect(purposeOf("https://example.com/blog/pricing-explained")).toBe("blog");
  });

  it("falls back to the headings only where the address says nothing", () => {
    expect(purposeOf("https://example.com/p/9f2a", "Contact us", "")).toBe("contact");
    expect(purposeOf("https://example.com/x1", "", "Privacy Policy")).toBe("legal");
    expect(purposeOf("https://example.com/node/12", "About us — Example", "")).toBe("about");
  });

  it("matches a heading on word boundaries, never inside a longer word", () => {
    expect(purposeOf("https://example.com/n/1", "The roundabout way", "")).toBe("other");
    expect(purposeOf("https://example.com/n/2", "Planet mapping", "")).toBe("other");
  });

  it("calls the home page `other` rather than inventing a purpose for it", () => {
    expect(purposeOf("https://example.com/")).toBe("other");
    expect(purposeOf("https://example.com")).toBe("other");
  });

  it("is total: any input returns one of the eight purposes and never throws", () => {
    const inputs = ["", "not a url", "ftp://example.com/x", "https://example.com/%%%", "/relative"];
    for (const url of inputs) {
      const purpose = derivePurpose({ url, title: "", h1: "" });
      expect(PAGE_PURPOSES).toContain(purpose);
    }
  });
});

describe("what a site's documents say", () => {
  it("reads the addresses a bakery's sitemap wraps in CDATA", async () => {
    const html = "<urlset><url><loc><![CDATA[https://example.com/brot]]></loc></url><url><loc>https://example.com/a?b=1&amp;c=2</loc></url></urlset>";
    const cost = { recordFetch: async (call: { run: () => Promise<unknown> }) => ({ payload: await call.run(), fresh: true, costCents: 0 }) } as unknown as CostContext;
    const reader = {
      expired: () => false,
      bytesLeft: () => 1_000_000,
      read: async (url: string) => ({ outcome: { ok: true, status: 200, url, html, bytes: html.length, readAt: new Date(0), headers: {} } }),
    } as unknown as BoundedReader;
    const { urls } = await sitemapUrls(cost, { homeUrl: "https://example.com/", sitemaps: [] }, reader);
    expect(urls).toEqual(["https://example.com/brot", "https://example.com/a?b=1&c=2"]);
  });

  it("keeps a German bakery's umlauts in the encoding its page is written in", () => {
    const latin1 = (text: string): Buffer => Buffer.from(text, "latin1");
    expect(decodeBody(latin1("<title>Bäckerei Müller</title>"), "text/html; charset=iso-8859-1")).toBe("<title>Bäckerei Müller</title>");
    expect(decodeBody(latin1('<meta charset="windows-1252"><p>Brötchen 2 \x80</p>'), "text/html")).toContain("Brötchen 2 €");
    // A server's default header over a page that is UTF-8, and a name no decoder knows.
    expect(decodeBody(Buffer.from("Café"), "text/html; charset=iso-8859-1")).toBe("Café");
    expect(decodeBody(latin1("Café"), "text/html; charset=nonsense")).toBe("Caf\uFFFD");
  });

  it("tells our page from the customer's where only the query differs", () => {
    const ours = { addresses: new Set(["example.com/?p=12", "example.com/guide"]), hosts: new Set<string>() };
    expect(["https://www.example.com/?p=12&utm_source=a", "https://example.com/guide/?ref=nav"].map((url) => isOurPage(ours, url))).toEqual([true, true]);
    expect(["https://example.com/", "https://example.com/?p=13"].map((url) => isOurPage(ours, url))).toEqual([false, false]);
  });
});

describe("dedupeKey", () => {
  it("gives one address one key, whatever its slashes and tracking", () => {
    expect(dedupeKey("https://Example.com/menu//?b=2&utm_source=x&a=1&gclid=3#top")).toBe("https://example.com/menu?a=1&b=2");
    expect(dedupeKey("https://example.com//?utm_source=x")).toBe("https://example.com/");
    expect(dedupeKey(`https://example.com/${"/".repeat(1_900)}x/`)).toBe(`https://example.com/${"/".repeat(1_900)}x`);
  });

  it("gives an address longer than any page's no key, in no time", () => {
    const from = performance.now();
    expect(dedupeKey(`https://example.com/${"/".repeat(400_000)}x`)).toBeNull();
    expect(performance.now() - from).toBeLessThan(3_000);
  });
});
