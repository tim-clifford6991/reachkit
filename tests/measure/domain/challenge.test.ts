// SPEC §2 (issue 1379) — a bot-protection page is told from the site's own.
//
// The pages are real: what each site answered the `reachkit-measure` reader
// on 2026-10-10 (gusto.com and freshworks.com: their stored `fetches` rows),
// with the reader's address replaced. The long ones are cut to the part the
// detector reads.
import "../../generate/env.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import dns from "node:dns";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saysNothing } from "@/lib/measure/blank-page";
import { challengeOf, isProtectionName, notTheSiteOf } from "@/lib/measure/challenge";
import type { CostContext } from "@/lib/costs";
import { measureDomain, withMeasuredPages, type MeasurePorts } from "@/lib/measure";
import { measuredPagesOf, storedFactsOf } from "@/lib/measure/pages";
import { websiteResolves } from "@/lib/site-address";
import { crawlSite } from "@/lib/site-profile/crawl";
import type { CrawlPorts } from "@/lib/site-profile/crawl-reader";

const page = (name: string): string => readFileSync(join(__dirname, "fixtures/challenge", name), "utf8");

describe("challengeOf", () => {
  it.each([
    ["Cloudflare's block page (sage.com)", 403, {}, "cloudflare-block.sage.com.html", "Cloudflare"],
    ["a firewall refusal behind Cloudflare (udemy.com)", 403, {}, "cloudflare-forbidden.udemy.com.html", "Cloudflare"],
    ["DataDome's captcha (g2.com)", 403, {}, "datadome.g2.com.html", "DataDome"],
    ["PerimeterX's press-and-hold (zillow.com)", 403, {}, "perimeterx.zillow.com.html", "PerimeterX"],
    [
      "a managed challenge under the site's own title (glassdoor.com)",
      403,
      { "cf-mitigated": "challenge", server: "cloudflare" },
      "cloudflare-managed.glassdoor.com.html",
      "Cloudflare",
    ],
    // Issue 1418: stored before issue 1379, so no headers were kept. Both
    // were scored 0, Invisible, off the page's `noindex`.
    ["Cloudflare's managed challenge, stored without headers (gusto.com, 2026-10-08)", 403, {}, "cloudflare-challenge.gusto.com.html", "Cloudflare"],
    ["Cloudflare's managed challenge, stored without headers (freshworks.com, 2026-10-09)", 403, {}, "cloudflare-challenge.freshworks.com.html", "Cloudflare"],
  ] as const)("reads %s as the protection's page", (_what, status, headers, file, vendor) => {
    expect(challengeOf({ status, headers, html: page(file) })).toBe(vendor);
  });

  it("reads a challenge title at any status", () => {
    const html = "<html><head><title>Just a moment...</title></head><body></body></html>";
    expect(challengeOf({ status: 200, html })).toBe("Cloudflare");
  });

  it.each([
    // The script Cloudflare adds to every page it lets through.
    ["a page behind Cloudflare (crunchbase.com)", { server: "cloudflare" }, "site.crunchbase.com.html"],
    ["a page behind Akamai (nike.com)", { server: "AkamaiGHost" }, "site.nike.com.html"],
  ] as const)("reads %s as the site's own", (_what, headers, file) => {
    expect(challengeOf({ status: 200, headers, html: page(file) })).toBeNull();
  });

  // Imperva's JavaScript challenge, served with a 200 to a non-browser
  // reader: a noindex, the challenge's script and an empty body.
  it("reads Imperva's empty challenge page served with a 200 as Imperva's (bettys.co.uk)", () => {
    expect(challengeOf({ status: 200, html: page("imperva-challenge.bettys.co.uk.html") })).toBe("Imperva");
  });

  it("reads a page of the site's own that carries Imperva's script and has its own text as the site's", () => {
    const words = "Afternoon tea, cakes and loose leaf tea from our Yorkshire bakery, delivered across the country. ".repeat(14);
    const html = `<html><head><title>Bakery</title><script src="/_Incapsula_Resource?SWJIYLWA=5074a744"></script></head><body><p>${words}</p></body></html>`;
    expect(challengeOf({ status: 200, html })).toBeNull();
  });

  it("does not call a site's own error page a challenge", () => {
    const html = "<html><head><title>Page not found | Example</title></head><body><h1>Not found</h1></body></html>";
    expect(challengeOf({ status: 404, html })).toBeNull();
    expect(challengeOf({ status: 503, html: "<title>Down for maintenance</title>" })).toBeNull();
  });
});

// Issue 1427: tattly.com's home read answered a 429 with the bare string
// `local_rate_limited`, and its profile was read off it.
describe("notTheSiteOf", () => {
  const NGINX_429 =
    "<html>\r\n<head><title>429 Too Many Requests</title></head>\r\n<body>\r\n<center><h1>429 Too Many Requests</h1></center>\r\n<hr><center>nginx</center>\r\n</body>\r\n</html>";

  it("reads a stored 429 page as an error answer, with the wait the server asked", () => {
    expect(notTheSiteOf({ status: 429, headers: { "retry-after": "2" }, html: NGINX_429 })).toEqual({
      kind: "error",
      status: 429,
      retryAfterMs: 2000,
    });
  });

  it("reads a bare `local_rate_limited` body as an error answer, whatever its status", () => {
    expect(notTheSiteOf({ status: 429, html: "local_rate_limited" })).toMatchObject({ kind: "error", status: 429 });
    expect(notTheSiteOf({ status: 200, html: "local_rate_limited" })).toMatchObject({ kind: "error", status: 200 });
    expect(notTheSiteOf({ status: 200, html: "  " })).toMatchObject({ kind: "error" });
  });

  it("reads a short rate-limit page served with a 200 as an error answer", () => {
    const html = "<html><body><h1>Too Many Requests</h1><p>Please slow down.</p></body></html>";
    expect(notTheSiteOf({ status: 200, html })).toMatchObject({ kind: "error", status: 200, retryAfterMs: null });
  });

  it("dates a `Retry-After` given as a date from the read", () => {
    const answer = notTheSiteOf({
      status: 503,
      headers: { "retry-after": "Wed, 14 Oct 2026 10:00:03 GMT" },
      html: "<title>Service Unavailable</title>",
      readAt: "2026-10-14T10:00:00.000Z",
    });
    expect(answer).toEqual({ kind: "error", status: 503, retryAfterMs: 3000 });
  });

  it("keeps a protection's page the protection's", () => {
    expect(notTheSiteOf({ status: 403, html: page("cloudflare-block.sage.com.html") })).toEqual({ kind: "protection", vendor: "Cloudflare" });
  });

  it("reads the site's own page as the site, a large one that names a rate limit in its scripts too", () => {
    expect(notTheSiteOf({ status: 200, headers: { server: "cloudflare" }, html: page("site.crunchbase.com.html") })).toBeNull();
    const app = `<html><body><h1>Design together</h1><script>${'{"modal_error_rate_limit_exceeded":"Signup attempt rate limit exceeded"}'.repeat(2000)}</script></body></html>`;
    expect(notTheSiteOf({ status: 200, html: app })).toBeNull();
  });
});

describe("a café's pages", () => {
  const AT = new Date("2026-12-24T08:00:00.000Z");
  const cost = {
    recordFetch: async (call: { run: () => Promise<unknown> }) => ({ payload: await call.run(), fresh: true, costCents: 0 }),
    capHit: () => true,
  } as unknown as CostContext;
  const measuredAt = async (status: number) => {
    const good = "<h1>What do we serve?</h1><p>We serve 12 coffees from 3 roasters, open since 2019.</p>";
    const ports = {
      fetchDocument: async (url: string) => {
        const home = url === "https://cafe.example/";
        const html = home ? `${good}<a href="https://www.cafe.example/prices/">Prices</a>` : status === 200 ? good : "<h1>Oops</h1><h2>Lost</h2><p>Nothing here, sorry.</p>";
        return { ok: true, status: home ? 200 : status, url, html, bytes: html.length, readAt: AT, headers: {} };
      },
      readRobots: async () => ({ ok: false, reason: "timeout" }),
    } as unknown as MeasurePorts;
    const measurement = await measureDomain(cost, { domain: "cafe.example", at: AT, tier: "deep" }, ports);
    return withMeasuredPages(cost, { measurement, domain: "cafe.example", tier: "deep", at: AT, pages: ["https://cafe.example/menu"] }, ports);
  };

  it("finds the price page behind a `www` link, and scores neither it nor another page where it answers an error", async () => {
    const read = await measuredAt(200);
    expect(read.pricing?.url).toBe("https://www.cafe.example/prices/");
    expect(read.text.pricing).toContain("12 coffees");
    for (const status of [404, 429, 500]) {
      const failed = await measuredAt(status);
      expect(failed.drivers.answerability).toEqual(read.drivers.answerability);
      expect(failed.pricing?.facts.kind).toBe("unmeasured");
      expect(failed.text.pricing).toBeNull();
    }
    const stored = { url: "https://cafe.example/menu", status: 404, html: "<h1>Oops</h1>", bytes: 13, readAt: AT.toISOString() };
    expect(storedFactsOf(stored, AT)).toEqual({ kind: "unmeasured", reason: "undeterminable", at: AT });
    expect(measuredPagesOf({ tier: "deep", domain: "cafe.example", pricingUrl: null, pages: ["https://www.cafe.example/"] })).toEqual([]);
  });
});

// Invented servers, each answering as `safeFetch` reports it: the name without `www.`, the name with it, and what is asked of either.
describe("a website that opens on one of its two names", () => {
  // What DNS knows: every name, unless a test says otherwise. A name left waiting never answers.
  let waiting: readonly string[] = [];
  beforeEach(() => {
    waiting = [];
    vi.spyOn(dns.promises, "lookup").mockImplementation(((host: string) => (waiting.includes(host) ? new Promise(() => undefined) : Promise.resolve({ address: "93.184.216.34", family: 4 }))) as never);
  });
  afterEach(() => vi.restoreAllMocks());
  const AT = new Date("2026-12-24T08:00:00.000Z");
  const BARE = "https://example.com/", WWW = "https://www.example.com/";
  type Answer = "dns" | "refused" | "certificate" | "waits" | "timeout" | "robots_disallowed" | number | { movedTo: string; then?: "dns" | "refused" };
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  /** `buys` is a free scan with money to spend: what it buys, and when. */
  const scan = async (servers: Readonly<Record<string, Answer>>, buys?: string[]) => {
    const began = Date.now(), bought = (what: string) => buys?.push(`${what} at ${Date.now() - began}`);
    const asked: string[] = [], robots: string[] = [], rows: { cacheKey: string; payload: unknown }[] = [];
    const cost = {
      recordFetch: async (call: { cacheKey: string; run: () => Promise<unknown> }) => {
        const payload = await call.run();
        rows.push({ cacheKey: call.cacheKey, payload });
        return { payload, fresh: true, costCents: 0 };
      },
      capHit: () => buys === undefined,
    } as unknown as CostContext;
    const ports = {
      rankedKeywords: async () => (bought("ranked"), await wait(1_000), { kind: "unmeasured", reason: "undeterminable", at: AT }),
      renderedPage: async () => (bought("render"), new Promise(() => undefined)),
      fetchDocument: async (url: string, opts?: { signal?: AbortSignal }) => {
        asked.push(url);
        if (servers[url] === "waits") {
          await Promise.race([wait(8_000), new Promise((resolve) => opts?.signal?.addEventListener("abort", resolve))]);
          return { ok: false, reason: "timeout", url, readAt: AT };
        }
        const answer = servers[url] ?? 200;
        if (answer === "certificate") return { ok: false, reason: "refused", connected: true, url, readAt: AT };
        if (typeof answer === "string") return { ok: false, reason: answer, url, readAt: AT };
        if (typeof answer === "object" && answer.then !== undefined) return { ok: false, reason: answer.then, url: answer.movedTo, readAt: AT };
        const html = '<h1>Fresh bread</h1><p>We bake 12 loaves each morning, open since 2019.</p><a href="/prices">Prices</a>';
        const at = typeof answer === "number" ? { status: answer, url } : { status: 200, url: answer.movedTo };
        return { ok: true, ...at, html, bytes: html.length, readAt: AT, headers: { "retry-after": "60" } };
      },
      readRobots: async (origin: string) => (robots.push(origin), { ok: false, reason: "timeout" }),
    } as unknown as MeasurePorts;
    const read = await measureDomain(cost, { domain: "example.com", at: AT, tier: buys === undefined ? "deep" : "free" }, ports);
    return { read, asked, robots, rows, took: Date.now() - began };
  };

  it.each(["dns", "refused"] as const)("is read on www where the bare name answers %s, stored as the same website", async (answer) => {
    const { read, asked, robots, rows } = await scan({ [BARE]: answer });
    expect(read).toMatchObject({ homeRefusal: null, openedAt: WWW, pricing: { url: `${WWW}prices` } });
    expect([asked, robots]).toEqual([[BARE, WWW, `${WWW}prices`], ["https://www.example.com"]]);
    // One website, one key: the row every other reader looks for.
    expect(rows[0]).toMatchObject({ cacheKey: BARE, payload: { url: WWW, openedAt: WWW } });
    expect(read.answersAt).toBeUndefined();
  });

  const HTTP = "http://example.com/", HTTP_WWW = "http://www.example.com/";
  it("is read on http where nothing takes a connection on https, everything beside it too", async () => {
    const { read, asked, robots, rows } = await scan({ [BARE]: "refused", [WWW]: "refused" });
    expect([asked, robots]).toEqual([[BARE, WWW, HTTP, `${HTTP}prices`], ["http://example.com"]]);
    expect(read).toMatchObject({ homeRefusal: null, openedAt: HTTP });
    expect(rows[0]).toMatchObject({ cacheKey: BARE, payload: { url: HTTP, openedAt: HTTP } });
    // A name in no DNS is on http no more than on https.
    expect((await scan({ [BARE]: "dns", [WWW]: "refused" })).asked).toEqual([BARE, WWW, HTTP_WWW, `${HTTP_WWW}prices`]);
    expect((await scan({ [BARE]: "refused", [WWW]: "dns", [HTTP]: "refused" })).asked).toEqual([BARE, WWW, HTTP]);
    expect((await scan({ [BARE]: "dns", [WWW]: "dns" })).asked).toEqual([BARE, WWW]);
  });

  it("never asks for http where a certificate is not the website's, or a name is slow", async () => {
    const forms: Readonly<Record<string, Answer>>[] = [{ [BARE]: "certificate", [WWW]: "refused" }, { [BARE]: "refused", [WWW]: "certificate" }, { [BARE]: "certificate", [WWW]: "certificate" }, { [BARE]: "refused", [WWW]: "timeout" }];
    for (const servers of forms) {
      const { read, asked } = await scan(servers);
      expect([asked, read.homeRefusal]).toEqual([[BARE, WWW], "refused"]);
    }
    expect((await scan({ [BARE]: "certificate" })).read.openedAt).toBe(WWW);
  });

  describe("whose lookup never comes back", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
        const ends = new AbortController();
        setTimeout(() => ends.abort(), ms);
        return ends.signal;
      });
    });
    afterEach(() => vi.useRealTimers());
    const timed = async (servers: Readonly<Record<string, Answer>>) => {
      const buys: string[] = [], scanning = scan(servers, buys);
      await vi.runAllTimersAsync();
      return { ...(await scanning), buys };
    };

    it("is read on www in the free scan's own time, and everything is bought before the stage ends", async () => {
      waiting = ["example.com"];
      const opened = await timed({ [BARE]: "waits" });
      expect([opened.read.openedAt, opened.buys, opened.took]).toEqual([WWW, ["ranked at 2500"], 3_500]);
      // Slow on www as well: the listing's report, no later than for any slow website.
      const slow = await timed({ [BARE]: "waits", [WWW]: "waits" });
      expect([slow.read.homeTimedOut, slow.asked, slow.buys, slow.took]).toEqual([true, [BARE, WWW], ["render at 5000", "ranked at 5000"], 8_500]);
    });

    it("ends as a slow website does where neither name is found, or the bare name is", async () => {
      for (const names of [["example.com", "www.example.com"], []]) {
        waiting = names;
        const { read, asked, buys, took } = await timed({ [BARE]: "waits" });
        expect([read.homeTimedOut, asked, buys, took]).toEqual([true, [BARE], ["render at 5000", "ranked at 5000"], 8_500]);
      }
    });

    it("looks no name up for a website that opens at once", async () => {
      expect((await timed({})).took).toBe(1_000);
      expect(dns.promises.lookup).not.toHaveBeenCalled();
    });
  });

  it("asks once, and reads as before, where the first name opens or moves the reader on", async () => {
    const opens: Readonly<Record<string, Answer>>[] = [{}, { [BARE]: { movedTo: WWW } }];
    for (const servers of opens) {
      const { read, asked, robots } = await scan(servers);
      expect([asked, robots, read.openedAt]).toEqual([[BARE, `${BARE}prices`], ["https://example.com"], undefined]);
    }
  });

  it("takes a refusal, an error, a slow answer and its robots.txt as the website's answer", async () => {
    for (const answer of [403, 429, 404, 503, "timeout", "robots_disallowed"] as const) expect((await scan({ [BARE]: answer })).asked).not.toContain(WWW);
  });

  it("takes a redirect as an answer, though the address it leads to does not open", async () => {
    for (const then of ["dns", "refused"] as const) {
      const { read, asked } = await scan({ [BARE]: { movedTo: "https://shop.example.org/", then } });
      expect([asked, read.homeRefusal]).toEqual([[BARE], then]);
      expect((await scan({ [BARE]: "dns", [WWW]: { movedTo: "https://shop.example.org/", then: "refused" } })).read.homeRefusal).toBe("dns");
    }
  });

  it("keeps the first name's failure where neither opens", async () => {
    for (const other of ["dns", "refused", "timeout"] as const) {
      expect((await scan({ [BARE]: "refused", [WWW]: other, [HTTP]: "refused", [HTTP_WWW]: "refused" })).read.homeRefusal).toBe("refused");
    }
  });

  it("is crawled from the name that opens, its sitemap and links included", async () => {
    const page = (url: string, body: string) => ({ ok: true, status: 200, url, html: `<h1>Bread</h1>${body}`, bytes: 99, readAt: AT, headers: {} });
    const loc = `<urlset><url><loc>${WWW}pricing</loc></url></urlset>`, link = '<a href="/about">About</a>';
    // Its home document read by the crawl, and handed over by a pass that found the name.
    for (const handed of [{ homeHtml: null }, { homeHtml: link, openedAt: WWW }]) {
      const asked: string[] = [];
      const ports = {
        fetchDocument: async (url: string) => {
          asked.push(url);
          return url.startsWith(WWW) ? page(url, url.endsWith("sitemap.xml") ? loc : link) : { ok: false, reason: "refused", url, readAt: AT };
        },
        readRobots: async () => ({ ok: false, reason: "timeout" }),
      } as unknown as CrawlPorts;
      const cost = { recordFetch: async (call: { run: () => Promise<unknown> }) => ({ payload: await call.run(), fresh: true, costCents: 0 }), capHit: () => false } as unknown as CostContext;
      const out = await crawlSite(cost, { domain: "example.com", homeUrl: BARE, sitemaps: [], ...handed }, ports);
      expect(out.pages.map(({ url }) => url)).toEqual([WWW, `${WWW}about`, `${WWW}pricing`]);
      expect(asked.filter((url) => !url.startsWith(WWW))).toEqual("openedAt" in handed ? [] : [BARE]);
    }
  });

  it("exists for setup and a typed competitor at either name, and a deeper host has one name", async () => {
    const lookup = vi.spyOn(dns.promises, "lookup") as unknown as { mockImplementation: (answer: (host: string) => Promise<unknown>) => void; mock: { calls: unknown[][] } };
    const names = async (domain: string, known: string | null) => {
      lookup.mock.calls.length = 0;
      lookup.mockImplementation(async (host) => (host === known ? { address: "93.184.216.34", family: 4 } : Promise.reject(new Error("ENOTFOUND"))));
      return [await websiteResolves(domain), lookup.mock.calls.map((call) => call[0])];
    };
    expect(await names("example.com", "example.com")).toEqual([true, ["example.com"]]);
    expect(await names("example.com", "www.example.com")).toEqual([true, ["example.com", "www.example.com"]]);
    expect(await names("example.com", null)).toEqual([false, ["example.com", "www.example.com"]]);
    expect(await names("shop.example.com", null)).toEqual([false, ["shop.example.com"]]);
  });
});

describe("saysNothing", () => {
  it("reads a shell whose title names the business as saying it (baeckerei-hinkel.de)", () => {
    const html = page("site.baeckerei-hinkel.de.html");
    expect(challengeOf({ status: 200, html })).toBeNull();
    expect(saysNothing(html)).toBe(false);
  });
});

describe("isProtectionName", () => {
  it("refuses a protection's name for another site and keeps it for its own", () => {
    expect(isProtectionName("Cloudflare", "sage.com")).toBe(true);
    expect(isProtectionName("Just a moment...", "example.com")).toBe(true);
    expect(isProtectionName("Cloudflare", "cloudflare.com")).toBe(false);
    expect(isProtectionName("Sage", "sage.com")).toBe(false);
  });
});
