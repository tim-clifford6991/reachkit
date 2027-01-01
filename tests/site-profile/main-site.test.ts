// What the crawl reads off the main site's own pages, and never lends from somebody else's.
import "../generate/env";
import { describe, expect, it } from "vitest";
import { canonicalHome, linkOf, readMainSite } from "@/lib/site-profile/main-site";
import type { OurPages } from "@/lib/known-content/ours";

const OURS: OurPages = { addresses: new Set(["example.com/blog/our-post"]), hosts: new Set(["content.example.com"]) };

describe("the canonical home", () => {
  it("is the home's own canonical where it is on the site: a www. home with a language path", () => {
    const html = '<html><head><link rel="canonical" href="https://www.example.com/de/"></head></html>';
    expect(canonicalHome({ domain: "example.com", url: "https://www.example.com/de/", html })).toBe("https://www.example.com/de/");
    expect(canonicalHome({ domain: "example.com", url: "https://example.com/", html })).toBe("https://www.example.com/de/");
  });
});

describe("whether the main site links the content host", () => {
  const home = (links: string[], unfollowed: string[] = []) => ({ url: "https://example.com/", links, unfollowed });
  const ourPage = { url: "https://content.example.com/a-guide", links: ["https://content.example.com/"] };

  it("a content-host page linking itself is not the main site linking it", () => {
    expect(linkOf([home([]), ourPage], OURS, "content.example.com")).toBe("not_linked");
    // A page ReachKit published on the main site is ours too.
    expect(linkOf([{ url: "https://example.com/blog/our-post", links: ["https://content.example.com/"] }], OURS, "content.example.com")).toBe("not_linked");
  });
});

describe("the book and quote pages the main site's own header or nav links", () => {
  const actionsOf = (domain: string, homeUrl: string, body: string) =>
    readMainSite({ domain, homeUrl, homeHtml: `<html><body>${body}</body></html>`, pages: [], ours: OURS }).actions;

  it("a local plumber: its own book and estimate pages, book first, with no tracking parameter", () => {
    const nav = [
      "<header><nav>",
      '<a href="tel:+15125550142">Call (512) 555-0142</a>',
      '<a href="/get-a-quote">Free estimate</a>',
      '<a href="https://www.harborplumbing.com/schedule?utm_source=nav&amp;zip=78701#form">Book online</a>',
      "</nav></header>",
    ].join("");
    expect(actionsOf("harborplumbing.com", "https://www.harborplumbing.com/", nav)).toEqual([
      { kind: "book", url: "https://www.harborplumbing.com/schedule?zip=78701", book: "visit" },
      { kind: "quote", url: "https://www.harborplumbing.com/get-a-quote" },
    ]);
  });

  it("a word that only starts like demo or call books a visit: a demolition contractor, a callout plumber", () => {
    const book = (body: string) => actionsOf("example.com", "https://example.com/", `<header>${body}</header>`);
    expect(book('<a href="/booking">Book demolition</a>')).toEqual([{ kind: "book", url: "https://example.com/booking", book: "visit" }]);
    expect(book('<a href="/booking">Book a callout</a>')).toEqual([{ kind: "book", url: "https://example.com/booking", book: "visit" }]);
  });
});

describe("the phone number the main site states", () => {
  const phoneOn = (body: string) =>
    readMainSite({ domain: "example.com", homeUrl: "https://example.com/", homeHtml: `<html><body>${body}</body></html>`, pages: [], ours: OURS }).phone;
  const ld = (node: Record<string, unknown>) => `<script type="application/ld+json">${JSON.stringify(node)}</script>`;

  it("third-party telephone: a review platform's Organization, an author or a venue never lends the business its number", () => {
    const platform = ld({ "@type": "Organization", name: "ReviewHub", url: "https://reviewhub.example.net/", telephone: "+1 800 555 0100" });
    const author = ld({ "@type": "Person", name: "Dana", url: "https://example.com/about/dana", telephone: "+1 512 555 0177" });
    const venue = ld({ "@type": "MusicEvent", name: "Open day", url: "https://example.com/events/open-day", telephone: "+1 512 555 0188" });
    const place = ld({ "@type": "Place", name: "Our yard", url: "https://example.com/visit", telephone: "+1 512 555 0166" });
    const plumber = ld({ "@type": "Plumber", name: "Harbor Plumbing", telephone: "(512) 555-0142" });
    expect(phoneOn(`${platform}${author}${venue}${place}${plumber}`)).toBe("(512) 555-0142");
    expect(phoneOn(`${platform}${author}${venue}`)).toBeNull();
    expect(phoneOn(place)).toBeNull();
  });

  it("a type written as a schema.org address is the same type: an author on the site never lends the number", () => {
    const author = ld({ "@type": "https://schema.org/Person", name: "Dana", url: "https://example.com/about/dana", telephone: "+1 512 555 0177" });
    expect(phoneOn(author)).toBeNull();
  });
});
