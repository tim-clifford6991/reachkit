// BUILD §9 — everything the hosted edge reads, in one place. The edge answers strangers with no session, so it reads
// through `dbAdmin()` and writes nothing: nothing under `src/app/(hosted)/` can advance the state machine.
// Every column named is one the page, the sitemap or §9's record needs; `sites.user_id` is absent by construction.
// "Live" is one predicate, written once (`published_at` set, `unpublished_at` null), so the page, the sitemap and the
// 410 cannot disagree.
import { readRecordedFact, type RecordedFact } from "@/lib/generate/fact";
import { madeCounts, type MadeCounts } from "../../render/made-counts";
import { readFaq, type FaqEntry } from "../../render/faq";
import { dbAdmin } from "@/lib/db";
import { measuredLocale, type Locale } from "@/lib/locale/locales";
import { everyRow } from "@/lib/db/rows";
import { hostedHostIn, readLiveDestinations } from "../store";
import { liveUrlOnHost } from "./address";
import { REPLACED, slugOf } from "./moved";
import type { OwnPage } from "./home";
import { holdOf } from "../../take-down/standing";
import { storedSiteName } from "@/lib/site-profile/site-name";
import { pageTitle } from "@/lib/presentation/page-title";
import { siteZone } from "@/lib/scan/weekly/week";
import { datedAt, emptyToNull, readDescription, readHeading, readSectionHeading, speaksAsBusiness } from "./page-fields";
import { mainSiteOf, type MainSite } from "@/lib/site-profile/main-site-row";

export { readFaq, type FaqEntry } from "../../render/faq";
export { readDescription } from "./page-fields";

/** An offering page's sections drawn as cards, in the template's order. */
const CARDED = ["included", "price", "where_when"] as const;

/** A site as the edge sees it, with nothing about its owner. */
export interface HostedSite {
  siteId: string;
  domain: string;
  /** `<label>.<domain>` (SPEC §5): the stored host. */
  host: string;
}

/** Who the page is published by (UI-SPEC S19; §14.6: "Customer is publisher of record: their
 * domain, their identity"). `name` is the domain, the one identity fact the customer gave, never a
 * name we derived. No category draws no eyebrow; no zone writes dates in UTC, never a zone we
 * picked. */
export interface HostedPublisher {
  name: string;
  category: string | null;
  timeZone: string;
}

/** §8's grounded fact from `drafts.grounded_fact` (hard rule 1) and nowhere else, marked in the body with its source.
 *  `RecordedFact` is the shape generation writes and the draft view reads, so approved and shown are one record.
 *  `null` renders the body whole and unmarked. */
export type HostedGrounding = RecordedFact;

/** One live hosted page as a list draws it, with no body. `slug` is the published address's last segment. `liveUrl` is
 *  that slug on the host addressed now (SPEC §7), since the host is the site's and can move, so the canonical and the
 *  sitemap entry agree. */
export interface HostedListing {
  publicationId: string;
  siteId: string;
  slug: string;
  title: string;
  /** The stored title, where the business's own name is drawn in another spelling: a *See also* line written before carries it. */
  storedTitle?: string;
  /** The H1 (SPEC §7) from `drafts.meta.heading`, or `null` where the title is the heading. */
  heading: string | null;
  /** The pair the page was written for, which its title, dates and surrounding words follow. */
  locale: Locale;
  /** `drafts.meta.description`, or `null`. */
  description: string | null;
  /** Whose page it is: the header, eyebrow, byline and footer come from this alone. */
  publisher: HostedPublisher;
  /** SPEC §7: the byline as generation recorded it (`drafts.attribution`), or `null`. */
  byline: string | null;
  /** Written as the business's own service or product page
   *  (`drafts.meta.contentType`); absent reads as not. */
  offering?: boolean;
  /** SPEC §0 business fit of the page's opportunity, 0–3, or `null` where
   *  no pass judged it: only a 3 earns the compact block. */
  businessFit?: number | null;
  /** When this version went live. On a page that has been refreshed it is
   *  the update's date, and `firstPublishedAt` is the page's own. */
  publishedAt: Date;
  /** When the address first carried a page: the oldest live publication at the slug, as an update is a new one. */
  firstPublishedAt: Date;
  liveUrl: string;
  /** The search the page was written for. */
  targetQuery: string;
}

/** One live hosted page whole, as its article renders it. */
export interface HostedPage extends HostedListing {
  bodyMd: string;
  faq: readonly FaqEntry[];
  /** What the page is grounded in, or `null` where nothing was recorded. */
  grounded: HostedGrounding | null;
  /** SPEC §7: the made-with note's number, or `null` where the row records none. */
  made: MadeCounts | null;
  /** The heading of an offering page's "Where and when" section, as
   *  generation recorded it (`drafts.meta.sections`); absent or `null` where
   *  it recorded none. */
  whereWhen?: string | null;
  /** The headings of an offering page's sections the board draws as cards (included, price, where and when), as recorded. */
  carded?: readonly string[];
}

interface PublicationRow {
  id: string;
  site_id: string;
  live_url: string | null;
  published_at: string | null;
  unpublished_at: string | null;
  sites: { domain: string | null; category: string | null; timezone: string | null } | null;
  drafts: {
    title: string | null;
    attribution: string | null;
    heading: string | null;
    description: string | null;
    dated_as: string | null;
    corrected_at?: string | null;
    content_type: string | null;
    locale?: unknown;
    body_md?: string | null;
    opportunities: {
      target_query: string;
      business_fit: number | null;
    } | null;
  } | null;
}

/** The list's one select: only the meta fields a list draws, never a
 *  body, the grounded fact or the whole meta, since every list read would carry each page's text. */
const SITE_COLUMNS = "sites!inner(domain, category, timezone)";
const DRAFT_COLUMNS =
  "title, attribution, heading:meta->>heading, description:meta->>description, dated_as:meta->>datedAs, corrected_at:meta->>correctedAt, first_edited_at:meta->>first_edited_at, content_type:meta->>contentType, locale:meta->pack->locale";
const LIST_HEAD = `id, site_id, live_url, published_at, unpublished_at, ${SITE_COLUMNS}, drafts!inner(${DRAFT_COLUMNS}, ` as const;
const LIST_TAIL = "opportunities!inner(target_query, business_fit))";
const LIST_COLUMNS = `${LIST_HEAD}${LIST_TAIL}` as const;
const LIST_COLUMNS_WITH_BODY = `${LIST_HEAD}body_md, ${LIST_TAIL}` as const;

/** The site served on this host, or `null`. The label is the customer's (SPEC §5), so the host is stored and matched
 *  whole: exact match, no fallback, and the partial unique index gives one answer. Only a live host serves: a site
 *  waiting for DNS has not yet proved the host is its own. */
export async function hostedSiteForHostname(host: string): Promise<HostedSite | null> {
  const name = host.trim().toLowerCase();
  if (name === "") return null;
  const { data, error } = await dbAdmin()
    .from("destinations")
    .select("site_id, hostname, sites!inner(domain)")
    .eq("hostname", name)
    .eq("kind", "hosted")
    .eq("hostname_state", "live")
    .is("deleted_at", null)
    .limit(1);
  if (error !== null || data === null) throw new Error("hosted site read failed");
  const row = data[0];
  if (row === undefined) return null;
  const domain = row.sites?.domain ?? null;
  if (domain === null || domain.trim() === "") return null;
  return { siteId: row.site_id, domain, host: name };
}

/** A title with the business's own name as its page's header spells it. Loaded as a page is drawn: the word list behind it is heavy. */
async function ownSpelling(a: { siteId: string; domain: string; host: string }): Promise<(title: string) => string> {
  const [{ ownSpelled }, { name }] = await Promise.all([import("@/lib/generate/rules/own-name"), hostedIdentity(a)]);
  // A business with no name held goes by its domain, which is no spelling.
  return (title) => (name === a.domain ? title : ownSpelled(title, name));
}

function toListing(row: PublicationRow, host: string, spelled: (title: string) => string): HostedListing | null {
  const draft = row.drafts;
  const opportunity = draft?.opportunities ?? null;
  if (draft === null || opportunity === null) return null;
  if (row.live_url === null || row.published_at === null) return null;
  const slug = slugOf(row.live_url);
  if (slug === null) return null;

  const domain = row.sites?.domain ?? null;
  // No domain, no publisher and no address: `null`, never a page with a blank for the customer's name.
  if (domain === null || domain.trim() === "") return null;

  // The one composer, on the host that resolved: see `HostedListing.liveUrl`.
  const liveUrl = liveUrlOnHost({ host, slug });
  const meta = { heading: draft.heading, description: draft.description, datedAs: draft.dated_as, correctedAt: draft.corrected_at ?? null };
  const heading = readHeading(meta);
  const locale = measuredLocale(draft as Parameters<typeof measuredLocale>[0]);
  const stored = (draft.title ?? "").trim();
  // An edit that changes the title drops the heading written beside it, so an edited page still holding its own was not retitled.
  const typed = holdOf({ meta: draft, url: row.live_url }, new Set()) === "edited" && heading !== stored;
  const shown = (text: string): string => (typed ? pageTitle(text, locale.language) : spelled(pageTitle(text, locale.language)));
  const title = shown(draft.title ?? "");

  return {
    publicationId: row.id,
    siteId: row.site_id,
    slug,
    title,
    ...(title === pageTitle(draft.title, locale.language) ? {} : { storedTitle: stored }),
    heading: heading === null ? null : shown(heading),
    locale,
    description: readDescription(meta),
    publisher: {
      name: domain,
      category: emptyToNull(row.sites?.category ?? null),
      timeZone: siteZone(row.sites?.timezone),
    },
    byline: emptyToNull(draft.attribution ?? null),
    offering: draft.content_type === "offering",
    businessFit: opportunity.business_fit ?? null,
    publishedAt: datedAt(meta) ?? new Date(row.published_at),
    // A version dated later than it went live first went live then.
    firstPublishedAt: new Date(Math.min(datedAt(meta)?.getTime() ?? Infinity, Date.parse(row.published_at))),
    liveUrl,
    targetQuery: opportunity.target_query,
  };
}

/** How the business is drawn on its own blog (SPEC §7): its name, whether a logo is kept, and one line about it. */
export interface HostedIdentity {
  /** The name its stored profile gives it (`storedSiteName`), else the
   *  domain — the one name it gave. */
  name: string;
  /** The picture format of the kept logo, or `null` for a first-letter tile. */
  logoType: string | null;
  /** One line saying what the business does, or `null` where none is held. */
  line: string | null;
  /** The main site's canonical home, Organization and profiles, as the scan read them; else the pages link the bare domain. */
  mainSite?: MainSite | null;
  /** What the adopted market says the business sells, in a buyer's words,
   *  and the one place it serves where it serves one, with its region where
   *  one is stored: the compact block's headline and the "Serves" line.
   *  Absent or `null` where no market was adopted. */
  offer?: { category: string; place: string | null; region?: string | null } | null;
  /** Present on a business's own homepage and its articles: what it saved, which stands for everything above read of a website. */
  own?: OwnPage;
}

export interface IdentityRow {
  domain: string;
  site_name: string | null;
  home_title: string | null;
  logo_type: string | null;
  claims: unknown;
}

/** The adopted market off the stored `sites.market` blob, never the market module, which must stay out of the hosted graph. */
function offerOf(market: unknown): HostedIdentity["offer"] {
  const current = (market as { current?: { category?: unknown; serves?: { name?: unknown; region?: unknown } | null } } | null)?.current;
  const text = (value: unknown): string | null => (typeof value === "string" ? emptyToNull(value) : null);
  const category = text(current?.category);
  return category === null ? null : { category, place: text(current?.serves?.name), region: text(current?.serves?.region) };
}

/** The site's identity: three profile columns and one line, the site's own first claim where it
 * speaks as the business, else what its market says it sells. Never the job, which speaks of the
 * buyer, nor a setup answer (SPEC §7), which is a note for the writer. A failed read
 * throws, since what is drawn from it is cached. */
export async function hostedIdentity(a: { siteId: string; domain: string; host?: string }): Promise<HostedIdentity> {
  // Served on the domain itself, it is the business's own homepage, and nothing of it is read back.
  if (a.host === a.domain) return (await import("./home")).homeIdentity(a);
  const { readBusinessEdits } = await import("@/lib/site-profile/business/edits");
  const [profile, site, edits] = await Promise.all([
    dbAdmin()
      .from("site_profiles")
      .select("domain, site_name, home_title:inventory->0->>title, logo_type, claims, main_site")
      .eq("domain", a.domain)
      .limit(1),
    dbAdmin().from("sites").select("market").eq("id", a.siteId).limit(1),
    readBusinessEdits(a.siteId),
  ]);
  const error = profile.error ?? site.error;
  if (error) throw new Error(`hosted identity of ${a.siteId}: ${error.message}`);
  const row = profile.data?.[0];
  return identityOfRows({ domain: a.domain, own: edits.own.name, profile: row, market: site.data?.[0]?.market, removedClaims: edits.removed.claims ?? [], mainSite: mainSiteOf(row?.main_site ?? null) });
}

/** The identity off its stored rows, pure, so the scorecard (`scripts/panel/score.ts`) draws the page the host does. */
export function identityOfRows({ domain, own, profile: row, market: stored, removedClaims, mainSite }: { domain: string; own?: string | undefined; profile: IdentityRow | undefined; market: unknown; removedClaims: readonly string[] | null; mainSite: MainSite | null }): HostedIdentity {
  // The name the business gave itself; else the main site's own Organization name, so page and markup never contradict it; else the stored brand.
  const name = own ?? mainSite?.organization.name ?? (row === undefined ? null : storedSiteName(row, row.home_title)) ?? domain;
  const claims = Array.isArray(row?.claims) ? row.claims.flatMap((entry) => (typeof entry === "string" && entry.trim() !== "" ? [entry.trim()] : [])) : [];
  // A claim the customer removed is never printed, so where their removals could not be read none is.
  const removed = removedClaims?.map((entry) => entry.trim().toLowerCase());
  const claim = removed === undefined ? undefined : claims.find((entry) => !removed.includes(entry.toLowerCase()));
  const offer = offerOf(stored);
  const sells = offer ? offer.category.charAt(0).toUpperCase() + offer.category.slice(1) : null;
  return {
    name,
    logoType: emptyToNull(row?.logo_type ?? null),
    line: claim !== undefined && speaksAsBusiness(claim, name) ? claim : sells,
    ...(mainSite === null ? {} : { mainSite }),
    ...(offer === null ? {} : { offer }),
  };
}

/** Every live hosted page, newest first, on `host`: the sitemap is exactly this list and the render finds its page in
 *  it. `host` is an argument (SPEC §7), so a page states the address it answers at by construction. One page per
 *  address: the live row at a slug; the versions it replaced give only its first date. Bodies only for a search, or for `only` ids.
 *  A failed read throws, because an empty list says the blog has no pages. */
export async function livePagesForSite(siteId: string, host: string): Promise<HostedListing[]>;
export async function livePagesForSite(siteId: string, host: string, a: { withBody: true; only?: readonly string[] }): Promise<(HostedListing & { bodyMd: string })[]>;
export async function livePagesForSite(siteId: string, host: string, a?: { withBody?: true; only?: readonly string[] }): Promise<HostedListing[]> {
  const read = await everyRow(() => {
    const rows = dbAdmin()
      .from("publications")
      .select(a?.withBody === true ? LIST_COLUMNS_WITH_BODY : LIST_COLUMNS)
      .eq("site_id", siteId)
      .eq("destination", "hosted")
      .not("published_at", "is", null)
      .or(`unpublished_at.is.null,unpublish_outcome.eq.${REPLACED}`);
    return (a?.only === undefined ? rows : rows.in("id", [...a.only])).order("published_at", { ascending: false }).order("id", { ascending: false });
  });
  if (read.error !== null) throw new Error("hosted pages read failed");
  const data = read.data as PublicationRow[];
  if (data.length === 0) return [];
  const spelled = await ownSpelling({ siteId, domain: data[0]!.sites?.domain ?? "", host });
  // The live row at a slug is the page, newest first so it leads; the versions it replaced give its first date.
  const bySlug = new Map<string, HostedListing>();
  const live = (row: PublicationRow): boolean => (row.unpublished_at ?? null) === null;
  for (const row of data.sort((x, y) => Number(live(y)) - Number(live(x)))) {
    const listing = toListing(row, host, spelled);
    if (listing === null) continue;
    const page = a?.withBody === true ? { ...listing, bodyMd: row.drafts?.body_md ?? "" } : listing;
    const newest = bySlug.get(page.slug);
    if (newest === undefined) {
      if (live(row)) bySlug.set(page.slug, page);
    } else if (page.firstPublishedAt < newest.firstPublishedAt) newest.firstPublishedAt = page.firstPublishedAt;
  }
  // By the date a reader sees: a corrected page keeps its old one, so the row's own order is not newest first.
  return [...bySlug.values()].sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime());
}

/** One live page whole, by slug, and the site's other pages as listed: the list, then the one body, by its publication.
 *  A failed read throws, because `null` says no page is here. */
export async function livePageBySlug(
  siteId: string,
  slug: string,
  host: string
): Promise<{ page: HostedPage; others: HostedListing[] } | null> {
  const pages = await livePagesForSite(siteId, host);
  const listing = pages.find((page) => page.slug === slug);
  if (listing === undefined) return null;
  const { data, error } = await dbAdmin()
    .from("publications")
    .select("drafts!inner(body_md, meta, grounded_fact)")
    .eq("id", listing.publicationId)
    .limit(1);
  if (error !== null) throw new Error("hosted page read failed");
  const draft = data?.[0]?.drafts ?? null;
  if (draft === null) return null;
  const others = pages.filter((other) => other !== listing);
  return { page: wholePage(listing, draft, others), others };
}

/** A listing with what only its own article draws; a link whose words are another page's stored title reads as that page does. */
function wholePage(listing: HostedListing, draft: { body_md: string | null; meta: unknown; grounded_fact: unknown }, others: readonly HostedListing[]): HostedPage {
  const meta = draft.meta as Record<string, unknown> | null;
  return {
    ...listing,
    bodyMd: others.reduce((body, { storedTitle, title }) => (storedTitle === undefined ? body : body.replaceAll(`[${storedTitle}](`, () => `[${title}](`)), draft.body_md ?? ""),
    faq: readFaq(meta),
    grounded: readRecordedFact(draft.grounded_fact),
    made: madeCounts(meta, listing.publisher.name, draft.body_md ?? ""),
    whereWhen: readSectionHeading(meta, "where_when"),
    carded: CARDED.flatMap((key) => readSectionHeading(meta, key) ?? []),
  };
}

/** A draft as its page reads on `host`, for its own customer's screen: a live one at its `address`, any other as if it went
 *  live at `at`. A failed read throws. */
export async function draftAsPage(a: {
  draftId: string;
  siteId: string;
  host: string;
  address: string | null;
  at: Date;
}): Promise<{ page: HostedPage; others: HostedListing[] } | null> {
  const [{ data, error }, pages] = await Promise.all([
    dbAdmin()
      .from("drafts")
      .select(`id, site_id, body_md, meta, grounded_fact, ${DRAFT_COLUMNS}, ${SITE_COLUMNS}, opportunities(target_query, target_ref, family, business_fit)`)
      .eq("id", a.draftId)
      .eq("site_id", a.siteId)
      .limit(1),
    livePagesForSite(a.siteId, a.host),
  ]);
  if (error !== null) throw new Error("draft page read failed");
  const draft = data?.[0];
  if (draft === undefined) return null;
  const { target_ref: updates, family } = draft.opportunities ?? { target_ref: null, family: null };
  // The draft's id stands in for a slug not decided yet, which nothing draws.
  const address = a.address ?? (family === "improve" ? updates : null) ?? liveUrlOnHost({ host: a.host, slug: a.draftId });
  const standing = pages.find((page) => page.slug === slugOf(address));
  const at = (a.address === null ? undefined : standing?.publishedAt) ?? a.at;
  const listing = toListing(
    {
      id: draft.id,
      site_id: draft.site_id,
      live_url: address,
      published_at: at.toISOString(),
      unpublished_at: null,
      sites: draft.sites,
      drafts: { ...draft, opportunities: { target_query: draft.opportunities?.target_query ?? "", business_fit: draft.opportunities?.business_fit ?? null } },
    },
    a.host,
    await ownSpelling({ siteId: a.siteId, domain: draft.sites?.domain ?? "", host: a.host })
  );
  if (listing === null) return null;
  const firstPublishedAt = new Date(Math.min(listing.firstPublishedAt.getTime(), standing?.firstPublishedAt.getTime() ?? Infinity));
  const others = pages.filter((other) => other !== standing);
  return { page: wholePage({ ...listing, firstPublishedAt }, draft, others), others };
}

/** The draft's site and its host, since `deliver` is handed neither. No host is `null`: a destination with no hostname has
 *  no address, and delivery fails with a reason rather than composing one. A failed read throws, which `publish()` retries: the
 *  customer's connection is not what failed. */
export async function siteForDraft(draftId: string): Promise<Pick<HostedSite, "siteId" | "host"> | null> {
  // `.limit(1)`, as `.single()` reports a missing row as an error too.
  const { data, error } = await dbAdmin().from("drafts").select("site_id").eq("id", draftId).limit(1);
  if (error !== null || data === null) throw new Error(`siteForDraft(${draftId}): ${error?.message ?? "no answer"}`);
  const draft = data[0];
  if (draft === undefined) return null;
  const destinations = await readLiveDestinations(draft.site_id);
  if (destinations.error !== null) throw new Error(`siteForDraft(${draftId}): ${destinations.error.message}`);
  const host = hostedHostIn(destinations.data);
  return host === null ? null : { siteId: draft.site_id, host: host.hostname };
}

/** The index's `google-site-verification` token, public by design; `null` for one never issued. A failed read throws. */
export async function searchVerificationOfSite(siteId: string): Promise<string | null> {
  const { data, error } = await readLiveDestinations(siteId);
  if (error !== null) throw new Error(`search verification of ${siteId}: ${error.message}`);
  const token = data?.find((row) => row.kind === "hosted")?.search_verification?.google?.token;
  return typeof token === "string" && token !== "" ? token : null;
}
