// BUILD §9 — the hosted index: what a visitor sees at the root of a customer's hosted host (SPEC
// §7).
//
// Every live page of the site, newest first — the same list the sitemap is
// (`livePagesForSite`), so a page cannot be in one and missing from the
// other — and a search over it. A site that has published nothing says so
// rather than answering 404.
//
// **The search is a GET form and nothing else.** This surface carries no
// client JavaScript (see `page.tsx`), so the query is `?q=` on the address
// and the filter runs on the server: it works for a crawler, a reader with
// scripts off and a shared link alike, and it writes nothing.
//
// **It carries the customer's identity** (SPEC §7, the *Hosted index* board in `docs/DESIGN.md`):
// their header, the business's name and one line, the three newest pages featured, the rest as a
// grid of cards in numbered pages, every page A to Z in one closed disclosure, and their about
// card. Paging is `?page=` on the address, a link like the search is a form — no script. No
// ReachKit name, link or colour.
import type React from "react";
import { copy } from "@/lib/presentation/copy/reader";
import type { HostedListing } from "@/lib/publish/destinations/hosted";
import { speaksAsBusiness } from "@/lib/publish/destinations/hosted/page-fields";
import { Surface } from "@/ui/layout";
import { readingMinutes } from "./body";
import { AboutCard, BusinessLine, Glyph, HostedFooter, HostedHeader, indexPathOf, type HostedBusiness } from "./chrome";
import { TARGET, indexHref, writeDate } from "./present";
import { blogSchema } from "./seo";

/** The blog opens on a whole sentence: the business's own line where it is one, else what the blog holds. */
export function openingLine({ line, name }: Pick<HostedBusiness, "line" | "name">): string {
  return line !== null && speaksAsBusiness(line, name) ? line : copy("hosted.index.description", { publisher: name });
}

/** The query as the address carries it: the first `q`, trimmed, or empty. */
export function queryOf(raw: string | string[] | undefined): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return (value ?? "").trim();
}

/** A listed page, with its body where a search or a shown card read one. */
export type IndexedPage = HostedListing & { bodyMd?: string };

/** The pages a query keeps: every term, case-insensitively, somewhere in the
 *  title, the description or the body. An empty query keeps every page. */
export function matchPages(pages: readonly IndexedPage[], query: string): IndexedPage[] {
  const terms = query.toLowerCase().split(/\s+/).filter((term) => term !== "");
  if (terms.length === 0) return [...pages];
  return pages.filter((page) => {
    const text = `${page.title}\n${page.description ?? ""}\n${page.bodyMd ?? ""}`.toLowerCase();
    return terms.every((term) => text.includes(term));
  });
}

/** How many pages one page of the index shows: four rows of three. */
export const INDEX_PAGE_SIZE = 12;
/** How many of page 1's twelve the unfiltered index features above the grid. */
const FEATURED = 3;

/** The page number as the address carries it: the first `page`, a whole number from 1. Anything
 * else is the first page. A number past the last page is kept, so the route can answer it 404. */
export function pageOf(raw: string | string[] | undefined): number {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value !== undefined && /^[1-9]\d*$/.test(value) ? Number(value) : 1;
}

/** How many pages one search of the index runs to, twelve a page. Never fewer than when the newest led page 1 alone,
 *  so no `?page=` that answered before answers 404 now. */
export function indexPageCount(pages: readonly IndexedPage[], query: string): number {
  return Math.max(1, Math.ceil(matchPages(pages, query).length / INDEX_PAGE_SIZE));
}

/** The pages one page of one search shows: on page 1 of the unfiltered index the three newest are featured. The route
 *  reads the bodies of exactly these, for their read times. */
export function shownOn(pages: readonly IndexedPage[], query: string, page: number): { featured: IndexedPage[]; grid: IndexedPage[] } {
  const shown = matchPages(pages, query).slice((page - 1) * INDEX_PAGE_SIZE, page * INDEX_PAGE_SIZE);
  const featured = query === "" && page === 1 ? shown.slice(0, FEATURED) : [];
  return { featured, grid: shown.slice(featured.length) };
}

/** The page numbers the paging draws: every one up to seven, else the first, the current and its neighbours and the
 *  last, with `null` for each gap a number cannot fill. */
export function pageNumbers(current: number, count: number): (number | null)[] {
  const keep = count <= 7 ? [] : [1, current - 1, current, current + 1, count].filter((n) => n >= 1 && n <= count);
  const all: (number | null)[] = [];
  for (let n = 1; n <= count; n++) {
    if (count <= 7 || keep.includes(n)) all.push(n);
    else if (keep.includes(n - 1) && keep.includes(n + 1)) all.push(n);
    else if (all.at(-1) !== null) all.push(null);
  }
  return all;
}

function byTitle(a: IndexedPage, b: IndexedPage): number {
  return a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
}

/** A title's first letter, its diacritics folded (Ä is A), or `null` for one outside A–Z. */
function letterOf(title: string): string | null {
  const first = title.trim().normalize("NFD").replace(/\p{M}/gu, "").charAt(0).toUpperCase();
  return /^[A-Z]$/.test(first) ? first : null;
}

/** Every live page once, by first letter: titles outside A–Z first, then A to Z, each A–Z within. */
export function guidesByLetter(pages: readonly IndexedPage[]): { letter: string | null; pages: IndexedPage[] }[] {
  const groups = new Map<string | null, IndexedPage[]>();
  for (const page of [...pages].sort(byTitle)) {
    const letter = letterOf(page.title);
    groups.set(letter, [...(groups.get(letter) ?? []), page]);
  }
  return [...groups.entries()]
    .map(([letter, members]) => ({ letter, pages: members }))
    .sort((a, b) => (a.letter ?? "").localeCompare(b.letter ?? ""));
}

function GuideLinks({ pages }: { pages: readonly IndexedPage[] }): React.JSX.Element {
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm">
      {pages.map((entry) => (
        <li key={entry.publicationId}>
          <a href={`/${entry.slug}`} className={`link ${TARGET}`}>
            {entry.title}
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Every live page one click from the index, A to Z, closed until a reader opens it; every link is in the HTML. */
function AllGuides({ pages }: { pages: readonly IndexedPage[] }): React.JSX.Element {
  const groups = guidesByLetter(pages);
  const idOf = (letter: string | null): string => `az-${letter?.toLowerCase() ?? "other"}`;
  const labelOf = (letter: string | null): string => letter ?? copy("hosted.index.otherLetter");
  return (
    <details className="collapse collapse-arrow card-border bg-base-100 mt-12">
      <summary className="collapse-title flex flex-wrap items-center gap-3 font-bold">
        {copy("hosted.index.browse", { count: String(pages.length) })}
        <span className="badge">{pages.length}</span>
      </summary>
      <div className="collapse-content">
        <nav aria-label={copy("hosted.index.letters")} className="flex flex-wrap gap-x-3">
          {groups.map(({ letter }) => (
            <a key={idOf(letter)} href={`#${idOf(letter)}`} className={`link min-w-6 justify-center ${TARGET}`}>
              {labelOf(letter)}
            </a>
          ))}
        </nav>
        <div className="mt-4 gap-8 sm:columns-2 lg:columns-3">
          {groups.map(({ letter, pages: members }) => (
            <section key={idOf(letter)} aria-labelledby={idOf(letter)} className="mb-4 break-inside-avoid">
              <h3 id={idOf(letter)} className="text-base-content text-lg font-extrabold">
                {labelOf(letter)}
              </h3>
              <GuideLinks pages={members} />
            </section>
          ))}
        </div>
      </div>
    </details>
  );
}

/** A part of a meta line after the first, set off by a dot drawn in CSS, as the footer's are. */
const DOT = "before:mr-2.5 before:content-['·']";

/** What a card states above its title: the day the page was last published, and its article's own read time. */
function CardMeta({ page }: { page: IndexedPage }): React.JSX.Element {
  return (
    <p className="text-base-content/70 flex grow-0 flex-wrap gap-x-2.5 text-sm">
      <time dateTime={page.publishedAt.toISOString().slice(0, 10)}>{writeDate(page.publishedAt, page.publisher.timeZone)}</time>
      {page.bodyMd === undefined ? null : (
        <span className={DOT}>{copy("hosted.readingTime", { minutes: String(readingMinutes(page.bodyMd)) })}</span>
      )}
    </p>
  );
}

/** The hosted neutral fill for a filled action: the header's, never the product's primary colour. */
const FILLED = "border-base-content bg-base-content text-base-100";

/** A card's title link, stretched over the card so the whole card opens the guide. */
function CardTitle({ page, lead = false, className }: { page: IndexedPage; lead?: boolean; className: string }): React.JSX.Element {
  const Heading = lead ? "h2" : "h3";
  return (
    <Heading id={lead ? "featured" : undefined} className={`${className} tracking-tight text-balance`}>
      <a href={`/${page.slug}`} className={`link link-hover text-base-content after:absolute after:inset-0 ${TARGET}`}>
        {page.title}
      </a>
    </Heading>
  );
}

/** One card a guide; the homepage draws its newest the same way. */
export function GuideCards({ pages }: { pages: readonly IndexedPage[] }): React.JSX.Element {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {pages.map((entry) => (
        <li key={entry.publicationId} className="card card-border bg-base-100">
          <div className="card-body gap-2 p-5">
            <CardMeta page={entry} />
            <CardTitle page={entry} className="text-base font-bold" />
            {entry.description === null ? null : <p className="text-base-content/80 line-clamp-3 text-sm">{entry.description}</p>}
            <p className="text-base-content mt-auto grow-0 pt-2 text-sm font-semibold">{copy("hosted.index.read")}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The three newest: the newest large with its description and a button, the next two compact beside it. */
function Featured({ pages }: { pages: readonly IndexedPage[] }): React.JSX.Element {
  const [lead, ...next] = pages;
  return (
    <section aria-labelledby="featured" className="mb-12 grid gap-4 lg:grid-cols-3">
      <article className="card bg-base-200 lg:col-span-2">
        <div className="card-body gap-3 sm:p-8">
          <p className="eyebrow grow-0">{copy("hosted.index.latest")}</p>
          <CardMeta page={lead!} />
          <CardTitle page={lead!} lead className="text-2xl font-extrabold sm:text-3xl" />
          {lead!.description === null ? null : <p className="text-base-content/80 max-w-2xl">{lead!.description}</p>}
          <div className="card-actions mt-2">
            <a href={`/${lead!.slug}`} className={`btn relative z-10 ${FILLED}`}>
              {copy("hosted.index.read")}
            </a>
          </div>
        </div>
      </article>
      {next.length === 0 ? null : (
        <ul className="grid gap-4">
          {next.map((entry) => (
            <li key={entry.publicationId} className="card card-border bg-base-100">
              <div className="card-body gap-2 p-5">
                <CardMeta page={entry} />
                <CardTitle page={entry} className="text-base font-bold" />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Previous, the numbers and Next; on a phone only the current number sits between the two. */
function Paging({ query, current, count, root }: { query: string; current: number; count: number; root: string }): React.JSX.Element {
  return (
    <nav className="join mx-auto mt-10 flex w-fit" aria-label={copy("hosted.index.pages")}>
      {current === 1 ? null : (
        <a href={indexHref(query, current - 1, root)} rel="prev" className="btn btn-outline join-item">
          {copy("hosted.index.newer")}
        </a>
      )}
      {pageNumbers(current, count).map((n, i) =>
        n === null ? (
          // The gap is drawn in CSS, as the meta line's dot is: a mark, not a word.
          <span key={`gap-${i}`} aria-hidden="true" className="btn btn-disabled join-item hidden before:content-['…'] sm:inline-flex" />
        ) : (
          <a
            key={n}
            href={indexHref(query, n, root)}
            aria-label={copy("hosted.index.page", { page: String(n) })}
            aria-current={n === current ? "page" : undefined}
            className={`btn join-item min-w-11 ${n === current ? FILLED : "btn-outline hidden sm:inline-flex"}`}
          >
            {n}
          </a>
        )
      )}
      {current === count ? null : (
        <a href={indexHref(query, current + 1, root)} rel="next" className="btn btn-outline join-item">
          {copy("hosted.index.older")}
        </a>
      )}
    </nav>
  );
}

/** The count of live guides and the day the newest was added, over the title. */
function Summary({ pages }: { pages: readonly IndexedPage[] }): React.JSX.Element {
  const newest = pages.reduce((a, b) => (b.publishedAt > a.publishedAt ? b : a));
  const count = pages.length === 1 ? copy("hosted.index.count.one") : copy("hosted.index.count", { count: String(pages.length) });
  return (
    <p className="text-base-content/70 flex flex-wrap justify-center gap-x-2.5 text-sm font-semibold">
      <span>{count}</span>
      <time dateTime={newest.publishedAt.toISOString().slice(0, 10)} className={DOT}>
        {copy("hosted.index.added", { date: writeDate(newest.publishedAt, newest.publisher.timeZone) })}
      </time>
    </p>
  );
}

export function HostedIndex({
  business,
  canonical,
  pages,
  query,
  page,
}: {
  business: HostedBusiness;
  /** The index's own address on the customer's host. */
  canonical: string;
  /** Every live page, newest first; the shown cards with their bodies. */
  pages: readonly IndexedPage[];
  query: string;
  /** The page of the list asked for, from 1. */
  page: number;
}): React.JSX.Element {
  const matched = matchPages(pages, query);
  const pageCount = indexPageCount(pages, query);
  // The route answers a page past the end 404 before it gets here.
  const current = Math.min(page, pageCount);
  const { featured, grid } = shownOn(pages, query, current);
  const heading = query !== "" ? copy("hosted.index.matches", { query }) : copy(current === 1 ? "hosted.index.recent" : "hosted.index.earlier");
  const label = copy("hosted.index.searchLabel");

  return (
    <Surface
      arms={{
        compact: { kind: "declared", note: "their header, the featured and grid cards one a line, Previous · current · Next, their footer" },
        medium: { kind: "declared", note: "the grid cards two a line, every page number" },
        wide: { kind: "declared", note: "the newest beside the next two, the grid cards three a line" },
      }}
    >
      {/* SPEC §7: `Blog` with its `WebSite`, naming the pages this page of the list shows and no
          others. */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: blogSchema({ business, canonical, listed: [...featured, ...grid] }) }} />

      <HostedHeader business={business} />

      <main className="mx-auto w-full max-w-5xl px-4 py-10">
        <div className="mx-auto flex max-w-3xl flex-col items-center gap-3 text-center">
          {pages.length === 0 ? null : <Summary pages={pages} />}
          <h1 className="text-base-content text-4xl font-extrabold tracking-tight text-balance">
            {copy("hosted.index.title", { publisher: business.name })}
          </h1>
          <BusinessLine business={business} line={openingLine(business)} className="text-base-content/70 max-w-2xl text-lg" />
          <form method="get" action={indexPathOf(business)} role="search" className="mt-5 w-full max-w-2xl">
            <label htmlFor="q" className="sr-only">
              {label}
            </label>
            <div className="join w-full">
              <input id="q" type="search" name="q" defaultValue={query} placeholder={label} className="input input-lg join-item w-full" />
              <button type="submit" className={`btn btn-lg join-item ${FILLED}`}>
                <Glyph name="search" />
                {copy("hosted.index.searchSubmit")}
              </button>
            </div>
          </form>
        </div>

        <div className="mt-12">
          {pages.length === 0 ? (
            <p className="text-base-content/70">{copy("hosted.index.empty")}</p>
          ) : matched.length === 0 ? (
            <p className="text-base-content/70">{copy("hosted.index.noMatch", { query })}</p>
          ) : (
            <>
              {featured.length === 0 ? null : <Featured pages={featured} />}

              {grid.length === 0 ? null : (
                <section aria-labelledby="articles">
                  <h2 id="articles" className="mb-4 text-xl font-bold tracking-tight">
                    {heading}
                  </h2>
                  <GuideCards pages={grid} />
                </section>
              )}

              {pageCount === 1 ? null : <Paging query={query} current={current} count={pageCount} root={indexPathOf(business)} />}

              {/* With twelve or fewer, page 1 already links every guide; a search is a list of matches. */}
              {query === "" && pages.length > INDEX_PAGE_SIZE ? <AllGuides pages={pages} /> : null}
            </>
          )}
        </div>

        {/* E8: the index asks once, under its guides, where an action is stored. */}
        <AboutCard business={business} />
      </main>

      <HostedFooter business={business} />
    </Surface>
  );
}
