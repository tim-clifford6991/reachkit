// DESIGN *Pages Live detail* (plate O2) — `/app/pages`: under the tile row, every page the Pages Live tile
// counts, read from the tile's own model, so the rows and the tile are one number. Opened from Visits, a
// source strip heads the list. Stored rows only.
import type React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { copy } from "@/lib/presentation/copy";
import { formatCount, formatShortDay, formatTime } from "../../_shell/format";
import { readNextDueOn, readPublishNext, readZone } from "../../_shell/provider";
import { inDemo } from "../../_session/demo";
import { loadFrom, loadShowAll, OVERVIEW } from "../../_overview/frame";
import { askedOf, checkedOf, liveRowsOf, LivePages } from "../../_overview/LivePages";
import { TabHead } from "../../_overview/TabHead";
import { DetailTiles } from "../../_overview/Tiles";
import { clicksWords, type Said } from "@/lib/measure/results-words";
import { readTiles } from "../../_overview/tiles-provider";
import type { Visits } from "@/lib/publish/reads/visits";

export const metadata: Metadata = { title: copy("meta.app.pages.title") };

const INK = "min-w-0 text-sm text-base-content/70";

export default async function PagesLivePage(p: { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<React.JSX.Element> {
  const [tz, nextDueOn, publishing, tiles, { all }, { from }] = await Promise.all([readZone(), readNextDueOn(), readPublishNext(), readTiles(), p.searchParams.then(loadShowAll), p.searchParams.then(loadFrom)]);
  if (tiles === null) throw new Error("pages: tiles unreadable");
  const rows = liveRowsOf(tiles, nextDueOn, tz);
  const unread = tiles.tiles.find((tile) => tile.key === "google")?.change?.kind === "unread";
  const placesAt = tiles.search.readAt;
  // The status line dates the places, so no newer "Checked" stands beside it.
  const checked = unread ? null : checkedOf(tiles);
  const asked = askedOf(tiles, rows.length);
  // The tile keeps the visits to a page since taken down, which the list no longer holds.
  const visits = tiles.visits?.n ?? 0;
  const gone = rows.length === 0 ? 0 : visits - rows.reduce((sum, row) => sum + (row.visits ?? 0), 0);
  const next = publishing.next;
  const paused = next === null && publishing.because === "publishing_paused";

  return (
    <div className={OVERVIEW} data-testid="pages-tab">
      <DetailTiles model={tiles} tab={from ?? "pages"} />
      <TabHead
        title={copy("overview.tile.short.pages")}
        testId="pages"
        lead={copy("overview.pages.lead")}
        measured={checked === null ? null : <p className="text-base-content/70">{copy("overview.detail.checked", { date: formatShortDay(checked, tz) })}</p>}
      />
      {from === "visits" ? <Sources visits={tiles.visits} clicks={clicksWords(tiles.tiles.find((tile) => tile.key === "visits"), { count: formatCount })} /> : null}
      {paused ? (
        <Link className={`link w-fit ${INK}`} href="/app/settings/pages" data-testid="pages-paused">
          {copy("overview.pages.paused")}
        </Link>
      ) : null}
      {unread && rows.length > 0 ? (
        <p role="status" data-testid="pages-google-unread">
          {placesAt === null
            ? copy("overview.tile.change.unread", { what: copy("overview.tile.short.google") })
            : copy("overview.google.unread", { date: formatShortDay(new Date(placesAt), tz) })}
        </p>
      ) : null}
      {asked === null ? null : (
        <p className={INK} data-testid="pages-asked">
          {copy("overview.pages.asked", { date: formatShortDay(asked.at, tz), n: formatCount(asked.n), m: formatCount(rows.length) })}
        </p>
      )}
      {gone <= 0 ? null : (
        <p className={INK} data-testid="pages-visits-gone">
          {copy(gone === 1 ? "pages.visits.gone.one" : "pages.visits.gone", { k: formatCount(gone), n: formatCount(visits) })}
        </p>
      )}
      {rows.length > 0 ? (
        <LivePages rows={rows} all={all || inDemo()} due={nextDueOn} timeZone={tz} />
      ) : paused ? null : (
        <p className={INK} data-testid="pages-none">
          {next === null ? copy("overview.tile.pages.none.of") : copy("overview.pages.none", { day: formatShortDay(next, tz), time: formatTime(next, tz) })}
        </p>
      )}
    </div>
  );
}

/** Where the 28 days' visits came from; opened directly stands apart, never added in. Unread draws nothing, never 0. */
function Sources(p: { visits: Visits | null; clicks: Said | null }): React.JSX.Element | null {
  const { visits } = p;
  if (visits === null) return null;
  const { google, ai, other } = visits.bySource;
  return (
    <div className="flex min-w-0 flex-col gap-1" data-testid="pages-sources">
      <p className="min-w-0 font-semibold wrap-anywhere">
        {copy("pages.visits.sources", { a: formatCount(google), b: formatCount(ai), c: formatCount(other) })}
      </p>
      <p className="min-w-0 text-sm">{copy("pages.visits.direct", { d: formatCount(visits.direct) })}</p>
      <p className="min-w-0 text-xs text-base-content/70">{copy("pages.visits.direct.note")}</p>
      {p.clicks === null ? null : <p className="min-w-0 text-sm">{copy(p.clicks.text, p.clicks.vars)}</p>}
    </div>
  );
}
