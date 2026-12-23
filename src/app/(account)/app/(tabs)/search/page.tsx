// SPEC §4 (plates O4, O8) — On Google's detail: back to Overview, the tiles with this one current,
// the head and its pills, then each live page on its own search, then Against Competitors' card.
//
// **Every read is a stored one, and the tile's own**: the rows are the On Google tile's pages, split as
// the tile counts them, so the tile and the pills state one number. No measurement, vendor call or model
// call happens on render.
import type React from "react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ArrowRight } from "lucide-react";
import { copy } from "@/lib/presentation/copy";
import { BLOG_LINK } from "@/lib/site-profile/blog-link";
import { formatCount, formatShortDay, formatTime } from "../../_shell/format";
import { readNextDueOn, readPublishNext, readZone } from "../../_shell/provider";
import { ISSUES_HREF } from "../../_overview/alerts";
import { readRivals } from "../../_overview/rivals-provider";
import type { PresenceCard } from "../../_overview/rivals-model";
import { ARROW_NUDGE, CARD_LIFT } from "@/ui/lift";
import { GoogleFilter } from "../../_overview/GoogleFilter";
import { GoogleTable } from "../../_overview/GoogleTab";
import { OVERVIEW } from "../../_overview/frame";
import { TabHead } from "../../_overview/TabHead";
import { DetailTiles } from "../../_overview/Tiles";
import { readTiles } from "../../_overview/tiles-provider";
import { readBlog } from "../../issues/provider";
import { spare } from "../../_session/demo";
import { IntentLink } from "../../_shell/IntentLink";

/** /app/search's own `<title>` (#945). */
export const metadata: Metadata = { title: copy("meta.app.search.title") };

const INK = "text-base-content/70";

/** Against Competitors under the rows: the twelve's first-page count beside the competitor with the most, linking the full screen. */
function RivalsCard(p: { card: PresenceCard }): React.JSX.Element | null {
  const { card } = p;
  if (card.of === 0) return null;
  const k = formatCount(card.you.count);
  const m = formatCount(card.of);
  const top = card.noRival ? undefined : [...card.rivals].sort((a, b) => b.count - a.count)[0];
  return (
    <IntentLink className={`card card-border min-w-0 bg-base-100 ${CARD_LIFT} hover:border-primary`} href="/app/rivals" data-testid="google-rivals">
      <span className="card-body min-w-0 gap-1.5 p-4 sm:p-5">
        <span className="card-title text-base">{copy("google.rivals.title")}</span>
        <span className="break-words">
          {top === undefined ? copy("google.rivals.line.alone", { k, m }) : copy("google.rivals.line", { k, m, competitor: top.domain, n: formatCount(top.count) })}
        </span>
        <span className="flex items-center gap-1 pt-1 text-sm font-semibold text-primary">
          {copy("google.rivals.all", { m })}
          <ArrowRight className={`size-4 ${ARROW_NUDGE}`} aria-hidden />
        </span>
      </span>
    </IntentLink>
  );
}

export default async function SearchTabPage(): Promise<React.JSX.Element> {
  const [timeZone, nextDueOn, publishing, tiles, rivals, blog] = await Promise.all([readZone(), readNextDueOn(), readPublishNext(), readTiles(), readRivals().catch(spare(null)), readBlog()]);
  // Unread rows are an error, never the no-pages line.
  if (tiles === null) throw new Error("search: tiles unreadable");
  const tile = tiles.tiles.find((t) => t.key === "google");
  const { on, notYet, readAt } = tiles.search;
  const live = on.length + notYet.length;
  // Before the first pass no page is counted either way.
  const counted = tile?.of.kind === "count";
  const of = tile?.of.kind === "count" ? tile.of : null;
  const counts = [
    of?.first === undefined ? null : copy("overview.google.first", { n: formatCount(of.first) }),
    !of?.u ? null : copy("overview.google.unchecked", { u: formatCount(of.u) }),
  ].filter((line) => line !== null).join(" ");
  const n = (k: number): string => (counted ? formatCount(k) : copy("unmeasured.dash"));
  const labels = {
    all: copy("overview.google.filter.all", { n: formatCount(live) }),
    showing: copy("overview.google.filter.on", { k: n(on.length) }),
    "not-yet": copy("overview.google.filter.not-yet", { m: n(notYet.length) }),
  };
  // Before the first pass every pill says when the check is due.
  const due = counted ? null : copy("overview.google.empty.due", { date: formatShortDay(nextDueOn, timeZone) });
  const empty = { all: due ?? copy("overview.google.empty.showing"), showing: due ?? copy("overview.google.empty.showing"), "not-yet": due ?? copy("overview.google.empty.not-yet") };
  const next = publishing.next;
  const read = readAt === null ? null : formatShortDay(new Date(readAt), timeZone);

  return (
    <div className={OVERVIEW} data-testid="search-tab">
      <DetailTiles model={tiles} tab="google" />
      <div className="flex min-w-0 flex-wrap items-end justify-between gap-4">
        <TabHead title={copy("overview.google.title")} testId="search" lead={copy("overview.google.lead")} measured={counts === "" ? null : <p className={INK}>{counts}</p>} />
        {live === 0 ? null : (
          <Suspense fallback={null}>
            <GoogleFilter label={copy("overview.google.filter.label")} labels={labels} />
          </Suspense>
        )}
      </div>
      {live === 0 ? (
        <p className={`max-w-prose ${INK}`} data-testid="google-none">
          {copy("overview.google.none")}
          {next === null ? null : ` ${copy("overview.google.none.next", { day: formatShortDay(next, timeZone), time: formatTime(next, timeZone) })}`}
        </p>
      ) : (
        <>
          {tile?.change?.kind === "unread" && read !== null ? (
            <p role="status" data-testid="google-unread">
              {copy("overview.google.unread", { date: read })}
            </p>
          ) : null}
          {blog === null || notYet.length === 0 ? null : (
            <IntentLink className="link link-primary inline-flex min-h-11 w-fit items-center wrap-anywhere" href={`${ISSUES_HREF}?fix=${BLOG_LINK}`} data-testid="google-blog-link">
              {copy("overview.google.blog-link", { host: blog.host })}
            </IntentLink>
          )}
          <GoogleTable
            on={on}
            notYet={notYet}
            next={formatShortDay(nextDueOn, timeZone)}
            timeZone={timeZone}
            empty={empty}
            checked={read === null ? null : copy("overview.detail.checked", { date: read })}
          />
        </>
      )}
      {rivals === null ? null : <RivalsCard card={rivals.firstPage} />}
    </div>
  );
}
