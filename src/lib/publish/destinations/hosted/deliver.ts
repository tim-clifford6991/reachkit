// BUILD §9 — the address a page goes live at, `https://{host}/{slug}`, or why it has none.
import type { RenderedPage } from "../../types";
import { liveUrlOnHost } from "./address";
import { addressesOwnPage } from "./own-page";
import { livePagesForSite, siteForDraft } from "./store";

/** A pure function of host and slug, so a retry finds the same address. Throws where a read fails, which is worth a retry. */
export async function addressFor(page: RenderedPage, draftId: string): Promise<{ liveUrl: string } | { refused: "destination_rejected" | "page_refused" }> {
  const site = await siteForDraft(draftId);
  // No address of its own: only the customer can give the site one.
  if (site === null) return { refused: "destination_rejected" };
  if (page.slug.trim() === "") return { refused: "page_refused" };
  // §7's update: only one of our own live pages on this host, as a new version at the same address.
  if (page.updateOf !== undefined) {
    const slugs = (await livePagesForSite(site.siteId, site.host)).map((live) => live.slug);
    if (!addressesOwnPage(page.updateOf, { host: site.host, slugs })) return { refused: "page_refused" };
  }
  return { liveUrl: liveUrlOnHost({ host: site.host, slug: page.slug }) };
}
