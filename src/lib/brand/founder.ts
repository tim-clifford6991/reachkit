// SPEC §1 Our own report only: who builds ReachKit, read from the byline on ReachKit's own newest live page, the row its article prints.
// In `src/lib/` so `/about` and the founder block in mail read one stored name, never a second literal.
import { HOSTED_SUBDOMAIN_LABEL, PREVIEW_HOST_SUFFIX } from "@/lib/config/constants";
import { hostedSiteForHostname, livePagesForSite } from "@/lib/publish/destinations/hosted/store";

/** What separates a name from its line in a byline: "Tim Clifford ·
 *  Founder, ReachKit" (SPEC §7, 2026-09-29) — or the comma or dash a founder
 *  typed instead: "Tim, Founder based in Berlin" (D53, issue 1268). The
 *  middle dot is the form setup shows, so it is read first. */
const BYLINE_SEPARATORS = [/\s+·\s+/, /\s+[–—|-]\s+/, /,\s+/] as const;

/** Where a line says the person is: "… based in Berlin, Germany". */
const PLACE = /(?:^|[\s,]+)(?:based|located|living)\s+in\s+(.+)$/i;

/** A byline as a person: the name, then what the line says they do and,
 *  where it states one, where they are. Nothing the byline does not say. */
export function personOf(byline: string): { name: string; jobTitle: string | null; place: string | null } {
  const said = byline.replace(/\s+/g, " ").trim();
  const separator = BYLINE_SEPARATORS.find((candidate) => candidate.test(said));
  const at = separator === undefined ? null : separator.exec(said);
  const name = at === null ? said : said.slice(0, at.index).trim();
  const line = at === null ? "" : said.slice(at.index + at[0].length).trim();
  const where = PLACE.exec(line);
  const jobTitle = (where === null ? line : line.slice(0, where.index)).replace(/[\s,;]+$/, "");
  const place = where?.[1]?.replace(/[\s.]+$/, "") ?? "";
  return { name, jobTitle: jobTitle === "" ? null : jobTitle, place: place === "" ? null : place };
}

export interface OwnNewestPage {
  /** The newest page of ReachKit's own site, or `null`. */
  page: { title: string; url: string } | null;
  /** Who that page's byline names, or `null` where it names no person. */
  founder: { name: string; place: string | null } | null;
}

const NONE: OwnNewestPage = Object.freeze({ page: null, founder: null });

/** ReachKit's own newest live page and its byline's person; nothing stored, nothing said. */
export async function ownNewestPage(): Promise<OwnNewestPage> {
  // By the stored host, which exactly one live destination holds.
  const site = await hostedSiteForHostname(`${HOSTED_SUBDOMAIN_LABEL}.${PREVIEW_HOST_SUFFIX}`);
  if (site === null) return NONE;
  const newest = (await livePagesForSite(site.siteId, site.host))[0];
  if (newest === undefined) return NONE;
  const byline = newest.byline === null ? null : personOf(newest.byline);
  return {
    page: { title: newest.title, url: newest.liveUrl },
    // A byline that is the business's own name is no person.
    founder:
      byline === null || byline.name === "" || byline.jobTitle === null
        ? null
        : { name: byline.name, place: byline.place },
  };
}

/** The founder's stored name, or `null` where it could not be read. */
export async function founderName(): Promise<string | null> {
  return (await ownNewestPage().catch(() => NONE)).founder?.name ?? null;
}
