// tests/publish/reads/crawler.test.ts — issue 1553.
//
// Googlebot is counted on a hosted page only from an address inside
// Google's published ranges, and bingbot from Bing's. An agent string is free text, so a
// "Googlebot" from anywhere else is not counted at all. The ranges are the
// engines' own JSON shape, answered by a fixture: no suite fetches them.
import "../../generate/env";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { classifyBlogRead } from "@/lib/publish/reads/classify";
import { AI_ANSWER_FETCHERS, AI_FETCHER_RANGES, AI_SEARCH_INDEXERS, SEARCH_CRAWLER_RANGES } from "@/lib/config/constants";

const GOOGLEBOT = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const BINGBOT = "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)";

/** Each engine's published list, in its own shape. */
async function ranges(url: string): Promise<unknown> {
  if (url === SEARCH_CRAWLER_RANGES.google) {
    return { creationTime: "2026-10-18T00:00:00", prefixes: [{ ipv6Prefix: "2001:4860:4801:10::/64" }, { ipv4Prefix: "66.249.64.0/27" }] };
  }
  return { prefixes: [{ ipv4Prefix: "157.55.39.0/24" }] };
}

// A fresh module each time, so no list read by one case answers another.
let crawlerVerdict: typeof import("@/lib/publish/reads/crawler").crawlerVerdict;
let countHostedRequest: typeof import("@/lib/publish/reads/count").countHostedRequest;
beforeEach(async () => {
  vi.resetModules();
  ({ crawlerVerdict } = await import("@/lib/publish/reads/crawler"));
  ({ countHostedRequest } = await import("@/lib/publish/reads/count"));
});

describe("issue 1553 — a search crawler is a claim until its address proves it", () => {
  it("Googlebot and bingbot are each claimed as a crawl by its agent string", () => {
    expect(classifyBlogRead({ userAgent: GOOGLEBOT, referer: null, utmSource: null })).toEqual({ engine: "google", kind: "crawl" });
    expect(classifyBlogRead({ userAgent: BINGBOT, referer: null, utmSource: null })).toEqual({ engine: "bing", kind: "crawl" });
  });

  it("an address inside the engine's published ranges is counted", async () => {
    expect(await crawlerVerdict(SEARCH_CRAWLER_RANGES.google, "66.249.64.7", ranges)).toBe("verified");
    expect(await crawlerVerdict(SEARCH_CRAWLER_RANGES.google, "2001:4860:4801:10::2a", ranges)).toBe("verified");
  });

  it("a Googlebot agent from an unverified address is not counted", async () => {
    expect(await crawlerVerdict(SEARCH_CRAWLER_RANGES.google, "203.0.113.9", ranges)).toBe("unverified_crawler");
    // Bing's address is not Google's crawler.
    expect(await crawlerVerdict(SEARCH_CRAWLER_RANGES.google, "157.55.39.200", ranges)).toBe("unverified_crawler");
    expect(await crawlerVerdict(SEARCH_CRAWLER_RANGES.google, null, ranges)).toBe("unverified_crawler");
    expect(await crawlerVerdict(SEARCH_CRAWLER_RANGES.google, "not-an-address", ranges)).toBe("unverified_crawler");
  });

  it("a list that could not be read verifies nobody, and is asked again next time", async () => {
    const failing = async (): Promise<unknown> => {
      throw new Error("offline");
    };
    expect(await crawlerVerdict(SEARCH_CRAWLER_RANGES.google, "66.249.64.7", failing)).toBe("ranges_unreadable");
    expect(await crawlerVerdict(SEARCH_CRAWLER_RANGES.google, "66.249.64.7", async () => ({ prefixes: [] }))).toBe("ranges_unreadable");
    expect(await crawlerVerdict(SEARCH_CRAWLER_RANGES.google, "66.249.64.7", ranges)).toBe("verified");
  });
});

it.each(Object.keys({ ...AI_ANSWER_FETCHERS, ...AI_SEARCH_INDEXERS }))("%s from an unlisted address counts nothing", async (agent) => {
  for (const url of Object.values(AI_FETCHER_RANGES).flatMap((lists) => Object.values(lists))) await crawlerVerdict(url, "157.55.39.1", ranges);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const writes: Promise<unknown>[] = [];
  const req = new NextRequest("https://content.example.com/a", { headers: { "user-agent": agent, "x-real-ip": "203.0.113.9" } });
  countHostedRequest(req, { host: "content.example.com", slug: "a" }, { waitUntil: (write) => void writes.push(write) });
  await Promise.all(writes);
  expect(warn.mock.calls).toEqual([[JSON.stringify({ event: "blog_read_skipped", reason: "unverified_crawler" })]]);
  warn.mockRestore();
});
