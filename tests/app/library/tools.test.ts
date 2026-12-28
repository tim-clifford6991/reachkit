// Issue 1458 — the two free tools read one page and report what a search
// engine and a share card would see. A recorded page, never the network.
import "../../generate/env";
import { afterEach, describe, expect, it, vi } from "vitest";
import { onPageChecks } from "@/app/(public)/tools/_check/checks";
import { pageAddress, readPage } from "@/app/(public)/tools/_check/read";
import { pageTags } from "@/app/(public)/tools/_check/tags";
import { refOf, TOOL_TAGS } from "@/lib/analytics/ref";
import { copy } from "@/lib/presentation/copy";
import { factsFound } from "@/app/(public)/tools/_check/facts";
import { pagesFor, readMore } from "@/app/(public)/tools/_check/site";
import { whatStopsGoogle } from "@/app/(public)/tools/_check/stops";
import * as fetcher from "@/lib/egress/safe-fetch";
import { parseRobotsTxt } from "@/lib/egress/robots";

const PAGE = `<!doctype html><html lang="en"><head>
<title>Bike servicing in Leeds</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="canonical" href="https://shop.example.com/service">
<meta property="og:title" content="Bike servicing">
<meta property="og:image" content="https://shop.example.com/card.png">
<script type="application/ld+json">{"@type":"LocalBusiness"}</script>
</head><body><h1>Bike servicing</h1><h1>Prices</h1><img src="a.png"><img src="b.png" alt="Workshop"></body></html>`;

describe("the address a visitor types", () => {
  it("reads a bare host and path as https, and refuses what names no public host", () => {
    expect(pageAddress("example.com/pricing")).toBe("https://example.com/pricing");
    expect(pageAddress("http://example.com/#top")).toBe("http://example.com/");
    for (const bad of ["", "localhost", "127.0.0.1", "ftp://example.com", "https://user@example.com", "example"]) {
      expect(pageAddress(bad), bad).toBeNull();
    }
  });
});

describe("what the on-page check finds on a page", () => {
  const checks = onPageChecks(pageTags("https://shop.example.com/service", PAGE)!);
  const of = (name: string) => checks.find((c) => c.name === name)!;

  it("says each tag that is there is fine, with what it found", () => {
    expect(of("tools.check.title")).toMatchObject({ fine: true });
    expect(of("tools.check.title").line).toContain("Bike servicing in Leeds");
    expect(of("tools.check.canonical").fine).toBe(true);
    expect(of("tools.check.viewport").fine).toBe(true);
    expect(of("tools.check.lang").fine).toBe(true);
    expect(of("tools.check.index").fine).toBe(true);
  });

  it("says what is missing or doubled, and names it", () => {
    expect(of("tools.check.description").fine).toBe(false);
    expect(of("tools.check.h1").line).toContain("2");
    expect(of("tools.check.share").line).toContain("og:description");
    expect(of("tools.check.images").line).toContain("1 of 2");
  });

  it("a page kept out of search by its header is not indexable", () => {
    const tags = pageTags("https://shop.example.com/", PAGE, { "x-robots-tag": "noindex" })!;
    expect(onPageChecks(tags).find((c) => c.name === "tools.check.index")?.fine).toBe(false);
  });
});

describe("business details for Google: only a label that says who runs the site", () => {
  const schemaOf = (...types: string[]) =>
    onPageChecks(
      pageTags(
        "https://example.com/",
        `<html><head>${types.map((t) => `<script type="application/ld+json">{"@type":"${t}"}</script>`).join("")}</head></html>`
      )!
    ).find((c) => c.name === "tools.check.schema")!;

  it("a local plumber says it is a plumber", () => {
    expect(schemaOf("WebSite", "Plumber", "LocalBusiness")).toEqual({
      name: "tools.check.schema",
      fine: true,
      line: copy("tools.check.schema.fine", { value: "a plumber" }),
    });
  });

  it("a SaaS says it is an organization, and a creator a person", () => {
    expect(schemaOf("Organization").line).toBe(copy("tools.check.schema.fine", { value: "an organization" }));
    expect(schemaOf("Person").fine).toBe(true);
  });

  it("labels that name no one are not business details", () => {
    expect(schemaOf("BreadcrumbList")).toMatchObject({ fine: false, line: copy("tools.check.schema.other") });
    expect(schemaOf("WebSite", "ImageObject")).toMatchObject({ fine: false, line: copy("tools.check.schema.other") });
    expect(schemaOf()).toMatchObject({ fine: false, line: copy("tools.check.schema.none") });
  });
});

describe("the hourly brake", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("a check the shared limiter refuses reads no page", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
      asked.push(String(input));
      return Promise.resolve(new Response("false", { status: 200, headers: { "content-type": "application/json" } }));
    });
    const read = await readPage("shop.example.com/service", new Headers({ "x-forwarded-for": "203.0.113.9" }));
    expect(read).toEqual({ ok: false, problem: "limit" });
    expect(asked).toEqual(["https://fixture.supabase.co/rest/v1/rpc/take_rate_limits"]);
  });

  it("reads a website however its address was typed, under one check, and shows the address that opened", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(new Response("true", { status: 200, headers: { "content-type": "application/json" } })));
    const read = async (typed: string, opens: string, shut = false, home = false) => {
      const asked = vi.spyOn(fetcher, "safeFetch").mockImplementation(async (url) =>
        url.startsWith(opens)
          ? shut ? { ok: false, reason: "robots_disallowed", url, readAt: new Date(0) } : { ok: true, status: 200, url, html: PAGE, bytes: 1, readAt: new Date(0), headers: {} }
          : { ok: false, reason: "refused", url, readAt: new Date(0) }
      );
      const page = await readPage(typed, new Headers({ "x-forwarded-for": "203.0.113.9" }), home);
      const urls = asked.mock.calls.map(([url]) => url);
      // One limit for every form, or a slow website would hold the visitor once for each.
      expect(new Set(asked.mock.calls.map(([, opts]) => opts?.signal)).size).toBe(1);
      expect(asked.mock.calls[0]![1]?.signal).toBeInstanceOf(AbortSignal);
      asked.mockRestore();
      return [page.ok || page.problem === "read" || page.problem === "robots" ? page.url : null, page.ok, urls.length];
    };
    expect(await read("example.com/menu", "https://example.com")).toEqual(["https://example.com/menu", true, 1]);
    expect(await read("example.com/menu", "https://www.")).toEqual(["https://www.example.com/menu", true, 2]);
    expect(await read("www.example.com/menu", "https://example.com", false, true)).toEqual(["https://example.com/", true, 2]);
    expect(await read("www.example.com", "http://example.com")).toEqual(["http://example.com/", true, 4]);
    expect(await read("http://example.com", "https://example.com")).toEqual(["https://example.com/", true, 3]);
    expect(await read("example.com", "https://www.", true)).toEqual(["https://www.example.com/", false, 2]);
    expect(await read("example.com", "nothing")).toEqual(["https://example.com/", false, 4]);
  });
});

describe("a tool's tag on the scan it leads to", () => {
  it("is kept by the scan's allow-list, in the only form the `scans.ref` column takes", () => {
    for (const tag of Object.values(TOOL_TAGS)) {
      expect(tag).toMatch(/^[a-z]{1,16}$/);
      expect(refOf(tag)).toBe(tag);
    }
  });
});

/** A home page with enough to read, in `lang`, holding `lines`. */
const site = (lang: string, lines: readonly string[], head = "") => ({
  url: "https://shop.example.com/",
  status: 200,
  headers: {},
  html: `<html lang="${lang}"><head>${head}</head><body>${lines.map((line) => `<p>${line}</p>`).join("")}<p>${"word ".repeat(60)}</p></body></html>`,
});
const rules = (text: string) => ({ ok: true as const, origin: "https://shop.example.com", readAt: new Date(0), absent: false, ...parseRobotsTxt(text) });

describe("what keeps a website off Google", () => {
  const kinds = (head: string, robots = "") => whatStopsGoogle(site("en", [], head), rules(robots))!.stops.map((stop) => stop.kind);

  it("finds nothing on a page Google may read and list, its own www address and other readers' rules included", () => {
    expect(kinds('<link rel="canonical" href="https://www.example.com/">', "User-agent: GPTBot\nDisallow: /")).toEqual([]);
  });

  it("says the rules were not read, beside what does stop Google", () => {
    const unread = whatStopsGoogle(site("en", [], '<meta name="robots" content="noindex">'), { ok: false, reason: "timeout" })!;
    expect([unread.rulesUnread, unread.stops.map((stop) => stop.kind)]).toEqual([true, ["noindex"]]);
  });

  it("names each thing that stops Google", () => {
    expect(kinds("", "User-agent: *\nDisallow: /")).toEqual(["rules"]);
    expect(kinds('<meta name="googlebot" content="none"><link rel="canonical" href="https://example.org/">')).toEqual(["noindex", "canonical"]);
  });
});

describe("the facts a text reader finds", () => {
  const found = (lang: string, ...lines: string[]) => Object.fromEntries(factsFound([site(lang, lines)]).map((each) => [each.fact, each.words]));

  it("reads them by their shape, in languages we hold no words of", () => {
    expect(found("fr", "12 rue de la Paix", "69002 Lyon", "Lundi – Vendredi", "7h00 – 19h30", "Coupe", "à 25 €/séance")).toEqual({
      where: "12 rue de la Paix, 69002 Lyon",
      hours: "Lundi – Vendredi 7h00 – 19h30",
      prices: "Coupe: à 25 €/séance",
    });
    expect(found("pl", "ul. Długa 10", "00-590 Warszawa", "Chleb", "14 zł", "Bułka", "2,50 zł", "Rogal", "6 zł")).toMatchObject({ where: "ul. Długa 10, 00-590 Warszawa", prices: "Chleb: 14 zł" });
  });

  it("never takes a size, a saving, a threshold, an empty cart, an event or a count for one of them", () => {
    expect(found("en", "$2M saved", "Save $500", "Free shipping over $50", "Cart $0.00", "Galaxy S24 5GB", "Seit 1998", "5000 Kunden", "10000 Happy Customers", "Webinar on Friday 12 June 10:00 - 11:00", "Delivery Mon-Fri 2-3 days")).toEqual({});
  });
});

// The bound is wide, so it holds on a slow machine.
describe("the limits on the length of what is read", () => {
  const LONG = 200_000;
  const quick = <T>(read: () => T): T => {
    const from = performance.now();
    const out = read();
    expect(performance.now() - from).toBeLessThan(4_000);
    return out;
  };

  it("cuts a long text before it is quoted", () => {
    const said = `We bake bread in town${" /".repeat(LONG)} today`;
    const [sells] = quick(() => factsFound([site("en", [], `<meta name="description" content="${said}">`)]));
    expect(sells).toMatchObject({ fact: "sells", words: "We bake bread in town" });
  });

  it("takes the language alone of what a page writes in `lang`, and keeps few of them", () => {
    const made = vi.spyOn(Intl, "supportedValuesOf");
    const builds = (lang: string): number => {
      made.mockClear();
      factsFound([site(lang, ["Coupe", "à 25 €/séance"])]);
      return made.mock.calls.length;
    };
    expect(builds("nl-NL")).toBe(1);
    for (let each = 0; each < 5; each++) expect(builds(`nl-x-${"abc-".repeat(LONG)}${each}`)).toBe(0);
    for (let each = 0; each < 30; each++) builds(`q${String.fromCharCode(97 + (each % 26))}${each < 26 ? "" : "a"}`);
    expect(builds("nl")).toBe(1);
    made.mockRestore();
  });

  it("passes over a link no page has, and reads a phone link inside another", () => {
    const links = `<a href="https://shop.example.com/${"/".repeat(LONG)}x">a</a>${'<a href="/contact">b'.repeat(900)}${"word ".repeat(LONG)}`;
    expect(quick(() => pagesFor(site("en", [links]), ["contact"]))).toEqual(["https://shop.example.com/contact"]);
    const [phone] = factsFound([site("en", ['<a href="/visit">Visit <a href="tel:01270000000">01270 000000</a></a>'])]);
    expect(phone).toMatchObject({ fact: "contact", words: "01270 000000" });
  });

  it("asks for every page at the reader's own size limit", async () => {
    const asked = vi.spyOn(fetcher, "safeFetch").mockResolvedValue({ ok: false, reason: "too_large", url: "https://shop.example.com/a", readAt: new Date(0) });
    await readMore(["https://shop.example.com/a"]);
    expect(asked.mock.calls.map(([, opts]) => opts?.maxBytes)).toEqual([undefined]);
    asked.mockRestore();
  });
});
