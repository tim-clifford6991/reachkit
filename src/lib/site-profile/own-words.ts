// src/lib/site-profile/own-words.ts — the pages a business is read from (SPEC §2): its own, never one ReachKit wrote, and as a
// browser draws them where the site serves an empty shell.
import { SITE_PROFILE } from "@/lib/config/constants";
import type { EvidencePage } from "@/lib/market/infer/evidence";
import type { CrawledPage } from "./crawl-page";
import { isEmptyShell } from "./knowledge/rendered";

export type ServedPage = EvidencePage & Partial<Pick<CrawledPage, "h1" | "unread">>;

/** The pages that hold any of the site's words: the drawn ones where the served ones are an empty shell. */
export function voicePages(served: readonly ServedPage[], rendered: readonly { url: string; text: string }[]): readonly ServedPage[] {
  const pages: readonly ServedPage[] = rendered.length > 0 && isEmptyShell(served) ? rendered.map(({ url, text }) => ({ url, title: "", text })) : served;
  return pages.filter((page) => page.unread === undefined && page.text.trim() !== "");
}

/** What each of these pages says now, at 0¢ off the site's own server: no words where it is gone, `null` where it did not load.
 *  On a site whose pages as `served` are an empty shell, a page as bare is one only a browser can read, and did not load either. */
export async function readAgain(urls: readonly string[], served: readonly ServedPage[]): Promise<ReadonlyMap<string, string | null>> {
  const again = new Map<string, string | null>();
  if (urls.length === 0) return again;
  const [{ BoundedReader, DEFAULT_PORTS, isGone }, { unreadPageOf }, { prose }] = await Promise.all([import("./crawl-reader"), import("@/lib/measure/blank-page"), import("@/lib/measure/prose")]);
  const reader = new BoundedReader(DEFAULT_PORTS, Date.now() + SITE_PROFILE.CRAWL_MS), queue = [...urls], shell = isEmptyShell(served);
  const saysNow = async (url: string): Promise<string | null> => {
    const outcome = (await reader.allows(url)) ? (await reader.read(url)).outcome : "aborted";
    if (outcome === "aborted") return null;
    if (isGone(outcome)) return "";
    if (!outcome.ok || outcome.status >= 400 || unreadPageOf(outcome.html) !== null) return null;
    const text = prose(outcome.html)?.text ?? null;
    return text !== null && shell && isEmptyShell([{ url, text }]) ? null : text;
  };
  try {
    await reader.paceBy(urls[0]!);
    while (queue.length > 0) await Promise.all(queue.splice(0, reader.concurrency()).map(async (url) => void again.set(url, await saysNow(url))));
  } finally {
    reader.close();
  }
  return again;
}

/** The customer's own pages among those crawled. Throws where which are ours cannot be read: then none is told apart, and what is held stands. */
export async function ownWords(a: { siteId: string; domain: string; pages: readonly ServedPage[] }): Promise<readonly ServedPage[]> {
  const [{ readOurPages, withoutOurPages }, { readHomepage }] = await Promise.all([import("@/lib/known-content/ours"), import("@/lib/market/homepage-store")]);
  // With no website of its own, the page in hand is what the business saved, written out from its record and never read back.
  if ((await readHomepage(a.siteId)) !== null) return voicePages(a.pages, []);
  const served = withoutOurPages(a.pages, await readOurPages({ domain: a.domain }));
  if (!isEmptyShell(served)) return voicePages(served, []);
  const [{ readMeasuredText }, { ownPages }] = await Promise.all([import("@/lib/measure/text"), import("./knowledge/build")]);
  const drawn = (await readMeasuredText({ siteId: a.siteId, customerOnly: true })).filter((page) => page.rendered === true);
  return voicePages(served, ownPages(drawn, a.domain));
}
