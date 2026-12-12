// SPEC §9 — where ReachKit hosts the blog live and the main site's own pages do not link it: the host, how it stands,
// and the link to paste. Read from the stored reading (`main_site.links`); nothing is fetched.
// The reads are imported at the call: a screen that only draws the row reaches no database.
import type { MainSite, MainSiteLink } from "./main-site-row";

/** Its row's id on Site Fixes, which the mail's line opens it at. */
export const BLOG_LINK = "blog_link";

export interface BlogLink {
  host: string;
  state: Exclude<MainSiteLink, "linked">;
  /** When a reading first found it so; `null` on a reading stored before that was kept. */
  since: Date | null;
}

/** The live hosted host's reading where the main site does not link it; `null` where none is live or it is linked. */
export function blogLinkOf(main: MainSite | null, hosted: { hostname: string; state: string } | null): BlogLink | null {
  if (main === null || hosted === null || hosted.state !== "live") return null;
  const host = hosted.hostname.trim().toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  const link = main.links.find((entry) => entry.host === host);
  if (link === undefined || link.state === "linked") return null;
  const since = link.since === undefined ? null : new Date(link.since);
  return { host: link.host, state: link.state, since: since === null || Number.isNaN(since.getTime()) ? null : since };
}

/** The menu link the customer pastes: their own hosted host, over https, and nothing else. */
export function pasteLink(host: string, anchor: string): string {
  return `<a href="https://${host}/">${anchor}</a>`;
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
