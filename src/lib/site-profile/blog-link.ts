// SPEC §9 — where ReachKit hosts the blog live and the main site's own pages do not link it: the host, how it stands,
// and what to paste: the menu link, and the feed a WordPress RSS block lists the newest pages from. Read from the stored reading (`main_site.links`); nothing is fetched.
// The reads are imported at the call: a screen that only draws the row reaches no database.
import { hostOf } from "@/lib/host";
import { isBareName } from "@/lib/market/homepage";
import type { MainSite, MainSiteLink } from "./main-site-row";

/** Its row's id on Site Fixes, which the Google screen's link opens it at. */
export const BLOG_LINK = "blog_link";

export interface BlogLink {
  host: string;
  state: Exclude<MainSiteLink, "linked">;
}

/** The live hosted host's reading where the main site does not link it; `null` where none is live or it is linked. */
export function blogLinkOf(main: MainSite | null, hosted: { hostname: string; state: string } | null): BlogLink | null {
  if (main === null || hosted === null || hosted.state !== "live" || isBareName(hosted.hostname)) return null;
  const host = hostOf(hosted.hostname);
  const link = main.links.find((entry) => entry.host === host);
  if (link === undefined || link.state === "linked") return null;
  return { host: link.host, state: link.state };
}

/** The menu link the customer pastes: their own hosted host, over https, and nothing else. */
export function pasteLink(host: string, anchor: string): string {
  return `<a href="https://${host}/">${anchor}</a>`;
}

/** The newest pages' feed, where every hosted host serves it. */
export function feedAddress(host: string): string {
  return `https://${host}/rss.xml`;
}

/** Never throws: a screen or a mail that cannot read it draws without it. */
export async function readBlogLink(a: { siteId: string; domain: string }): Promise<BlogLink | null> {
  try {
    const [{ hostedHostFor }, { readMainSite }] = await Promise.all([import("@/lib/publish/destinations/hosted/hostname"), import("./store")]);
    const [hosted, main] = await Promise.all([hostedHostFor(a.siteId), readMainSite(a.domain)]);
    return blogLinkOf(main, hosted);
  } catch {
    return null;
  }
}
