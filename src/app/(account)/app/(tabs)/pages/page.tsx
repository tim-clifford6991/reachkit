// DESIGN *Pages* — `/app/pages`: every live page's figures on Google, its visits and what AI did with it, as four cards and
// the one table they rank. Stored rows only, read by the one function the tiles and the Monday mail read.
import type React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { copy, wordsOf } from "@/lib/presentation/copy";
import { BLOG_LINK } from "@/lib/site-profile/blog-link";
import { formatShortDay, formatTime } from "@/lib/presentation/format";
import { IntentLink } from "../../_shell/IntentLink";
import { readNextDueOn, readPublishNext, readZone } from "../../_shell/provider";
import { LABEL_KEYS } from "../../_shell/verdict";
import { ISSUES_HREF } from "../../_overview/alerts";
import { loadRank, OVERVIEW, PAGES_HEAD, rankOf } from "../../_overview/frame";
import { pagesViewOf } from "../../_overview/pages-view";
import { OPENED_KEYS, TABLE_KEYS } from "../../_overview/pages-words";
import { PagesTable } from "../../_overview/PagesTable";
import { BackToOverview } from "../../_overview/Tiles";
import { readTiles } from "../../_overview/tiles-provider";
import { readBlog } from "../../issues/provider";

export const metadata: Metadata = { title: copy("meta.app.pages.title") };

const INK = "min-w-0 text-sm text-base-content/70";

export default async function PagesPage(p: { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<React.JSX.Element> {
  const [tz, nextDueOn, publishing, tiles, blog, asked] = await Promise.all([readZone(), readNextDueOn(), readPublishNext(), readTiles(), readBlog(), p.searchParams.then(loadRank)]);
  // Unread rows are an error, never the no-pages line.
  if (tiles === null) throw new Error("pages: tiles unreadable");
  const unread = tiles.tiles.find((tile) => tile.key === "google")?.change?.kind === "unread";
  const { live, google, ...view } = pagesViewOf(tiles, nextDueOn, tz, unread);
  const next = publishing.next;

  return (
    <div className={OVERVIEW} data-testid="pages-tab">
      <header className={PAGES_HEAD}>
        <div className="min-w-0">
          <BackToOverview />
          <h1 data-testid="pages-title">{copy("overview.tile.short.pages")}</h1>
        </div>
        {view.rows.length === 0 ? null : (
          <p className={INK} data-testid="pages-live">
            {live}
            {google === null ? null : <span className="max-sm:hidden"> {google}</span>}
          </p>
        )}
      </header>
      {view.rows.length > 0 ? (
        <PagesTable view={view} rank={rankOf(asked)} words={wordsOf([...TABLE_KEYS, ...OPENED_KEYS, ...LABEL_KEYS])}>
          {unread ? (
            <p role="status" data-testid="pages-google-unread">
              {tiles.googleReadAt === null
                ? copy("overview.tile.change.unread", { what: copy("overview.tile.short.google") })
                : copy("overview.google.unread", { date: formatShortDay(new Date(tiles.googleReadAt), tz) })}
            </p>
          ) : null}
          {blog === null || view.rows.every((row) => row.google === true) ? null : (
            <IntentLink className="link link-primary inline-flex min-h-11 w-fit items-center wrap-anywhere" href={`${ISSUES_HREF}?fix=${BLOG_LINK}`} data-testid="google-blog-link">
              {copy("overview.google.blog-link", { host: blog.host })}
            </IntentLink>
          )}
        </PagesTable>
      ) : next === null && publishing.because === "publishing_paused" ? (
        <Link className={`link w-fit ${INK}`} href="/app/settings/pages" data-testid="pages-paused">
          {copy("next-publish.paused")}
        </Link>
      ) : (
        <p className={INK} data-testid="pages-none">
          {next === null ? copy("overview.tile.pages.none.of") : copy("overview.pages.none", { day: formatShortDay(next, tz), time: formatTime(next, tz) })}
        </p>
      )}
    </div>
  );
}
