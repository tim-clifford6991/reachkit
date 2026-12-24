// SPEC §4 (plate O3) — the AI tile's detail: back to Overview, the tiles with
// this one current, the head and its lead, then each page an AI app read in
// 28 days or whose question was asked in the last four weeks.
//
// **Every read is a stored one, and the tile's own**: the lead states the
// tile's figure and the mentions beneath it (`aiAnswersOf`). No measurement,
// vendor call or model call happens on render.
//
// **It declares no `Surface`**: the shell's own layout owns this route's
// screen root.
import type React from "react";
import type { Metadata } from "next";
import { copy } from "@/lib/presentation/copy";
import { formatShortDay } from "../../_shell/format";
import { readNextDueOn, readZone } from "../../_shell/provider";
import { aiLead, AiNone, AiQuestionsCard } from "../../_overview/AiTab";
import { inDemo } from "../../_session/demo";
import { loadShowAll, OVERVIEW } from "../../_overview/frame";
import { TabHead } from "../../_overview/TabHead";
import { DetailTiles } from "../../_overview/Tiles";
import { readTiles } from "../../_overview/tiles-provider";

/** /app/ai-answers's own `<title>` (#945). */
export const metadata: Metadata = { title: copy("meta.app.ai-answers.title") };

export default async function AiAnswersTabPage(p: { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<React.JSX.Element> {
  const [timeZone, nextDueOn, tiles, { all }] = await Promise.all([readZone(), readNextDueOn(), readTiles(), p.searchParams.then(loadShowAll)]);
  // Unread rows are an error, never the first-check line.
  if (tiles === null) throw new Error("ai-answers: tiles unreadable");
  const model = tiles.questions;
  const fresh = new Set(tiles.google.rows.filter((row) => row.isNew).map((row) => row.id));
  const shown = model !== null && model.rows.length > 0 ? model : null;

  return (
    <div className={OVERVIEW} data-testid="ai-answers-tab">
      <DetailTiles model={tiles} tab="ai" />
      <TabHead
        title={copy("overview.tile.ai-answers.label")}
        testId="ai-answers"
        lead={aiLead(tiles.tiles.find((tile) => tile.key === "ai"))}
        measured={
          shown?.checkedAt == null ? null : (
            <p className="text-base-content/70" data-testid="ai-answers-measured">
              {copy("overview.detail.checked", { date: formatShortDay(shown.checkedAt, timeZone) })}
            </p>
          )
        }
      />
      {shown === null ? <AiNone due={nextDueOn} timeZone={timeZone} /> : <AiQuestionsCard model={shown} all={all || inDemo()} due={nextDueOn} fresh={fresh} timeZone={timeZone} />}
    </div>
  );
}
