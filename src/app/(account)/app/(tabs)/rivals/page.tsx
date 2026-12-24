// SPEC §4 *Competitors tab* (plate O5) — Against Competitors: back to Overview, the tiles with On Google
// current, the head, then the twelve main searches with the site beside each competitor and who AI answers mention.
//
// **Every read is a stored one**: the first-page counts are `readRivals().firstPage`, the one reader the Google detail's card
// and Settings › Market also read; the mentions are `namedOf` over the AI panel's answers. No measurement, vendor
// call or model call happens on render. It declares no `Surface`: the shell's layout owns the screen root.
import type React from "react";
import type { Metadata } from "next";
import { ANSWER_RATE_WEEKS } from "@/lib/config/constants";
import { copy } from "@/lib/presentation/copy";
import { formatShortDay } from "../../_shell/format";
import { readLastPass, readNextDueOn, readZone } from "../../_shell/provider";
import { readRivals } from "../../_overview/rivals-provider";
import { readPlanned } from "../../_overview/google-pages";
import { formatCount } from "../../_overview/present";
import { namedOf, type RivalsModel, type RivalsStart } from "../../_overview/rivals-model";
import type { AiAnswers } from "@/lib/measure/results";
import { RivalTable } from "../../_overview/RivalTable";
import { inDemo } from "../../_session/demo";
import { loadShowAll, OVERVIEW } from "../../_overview/frame";
import { TabHead } from "../../_overview/TabHead";
import { DetailTiles } from "../../_overview/Tiles";
import { readTiles } from "../../_overview/tiles-provider";

/** /app/rivals's own `<title>` (#945). */
export const metadata: Metadata = { title: copy("meta.app.rivals.title") };

/** "AI answers that mentioned each, last 4 weeks: …", over the tracked competitors and the site, most first, on one N. */
function aiLine(model: RivalsModel, answers: AiAnswers | null): string | null {
  const named = namedOf(answers, model.rivals);
  if (named.of === 0) return null;
  const counts = [...named.rivals.map((row) => ({ name: row.domain, n: row.count })), { name: copy("overview.rivals.you"), n: named.you.count }].sort((a, b) => b.n - a.n);
  const list = counts.map((row) => `${row.name} ${formatCount(row.n)}`).join(" · ");
  return copy("overview.rivals.ai", { w: formatCount(ANSWER_RATE_WEEKS), list, m: formatCount(named.of) });
}

/** Where the customer began, saying so where the searches have moved since. */
function startedLine({ k, changed }: RivalsStart): string {
  const started = copy("overview.rivals.started", { k: formatCount(k) });
  if (changed === 0) return started;
  return `${started} · ${changed === 1 ? copy("overview.rivals.moved.one") : copy("overview.rivals.moved", { n: formatCount(changed) })}`;
}

export default async function RivalsTabPage(p: { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<React.JSX.Element> {
  const [timeZone, nextDueOn, pass, model, planned, tiles, { all }] = await Promise.all([readZone(), readNextDueOn(), readLastPass(), readRivals(), readPlanned(), readTiles(), p.searchParams.then(loadShowAll)]);
  // Unread rows are an error, never a missing row of tiles.
  if (tiles === null) throw new Error("rivals: tiles unreadable");
  const { firstPage, measuredAt, start: began } = model;
  const shown = model.rows.length > 0;

  // Before the first Monday the tile's own reading is the deep pass's; a newer failed pass keeps the last places.
  const start = tiles.search.readAt === null;
  const failed = measuredAt !== null && pass?.kind === "ended" && pass.end.outcome === "failed" && Date.parse(pass.end.at) > measuredAt.getTime();
  const measured =
    measuredAt === null
      ? null
      : failed
        ? copy("overview.rivals.failed", { date: formatShortDay(measuredAt, timeZone) })
        : copy(start ? "overview.rivals.start" : "overview.detail.checked", { date: formatShortDay(measuredAt, timeZone) });

  // No tracked competitor counted: the site's column alone, and who holds those first pages (SPEC §4, 2026-10-09).
  const columns = firstPage.noRival ? [] : [...firstPage.rivals].sort((a, b) => b.count - a.count);
  const holders = model.firstPageHolders.join(", ");
  // One not checked yet may hold a first-page place, so "none of your competitors" waits for its check.
  const none = firstPage.noRival && model.pending.length === 0;

  return (
    <div className={OVERVIEW} data-testid="rivals-tab">
      <DetailTiles model={tiles} tab="google" />
      <TabHead
        title={copy("overview.tab.rivals")}
        testId="rivals"
        lead={shown ? copy("overview.rivals.lead", { m: formatCount(firstPage.of) }) : null}
        measured={
          measured === null ? null : (
            <p className="text-base-content/70" data-testid="rivals-measured">
              {measured}
            </p>
          )
        }
      />
      {shown ? (
        <RivalTable
          model={model}
          columns={columns}
          planned={planned}
          all={all || inDemo()}
          started={began === null ? null : startedLine(began)}
          pending={model.pending.length === 0 ? null : `${model.pending.join(", ")} · ${copy("settings.competitors.measured-from", { date: formatShortDay(nextDueOn, timeZone) })}`}
          holders={none ? (holders === "" ? copy("overview.rivals.first-page.none") : copy("overview.rivals.first-page.none.holders", { holders })) : null}
          ai={aiLine(model, tiles.answers)}
        />
      ) : (
        <p className="max-w-prose text-base-content/70" data-testid="rivals-none">
          {copy("overview.rivals.card.unmeasured")}
        </p>
      )}
    </div>
  );
}
