// SPEC §4 *Overview's four tiles* — the signed-in account's tiles and the list models their details
// render, read once a request and built by one function (`buildTiles`).
import { cache } from "react";
import { weekStartFor } from "@/lib/scan/weekly/week";
import { requireSetUpAccount } from "../_session/account";
import { readAnswers } from "./answers-provider";
import { readPublished } from "./content-provider";
import { aiQuestionsOf, type AiQuestions } from "./ai-pages";
import { buildTiles, type TilesView } from "./tiles-build";
import { spare } from "../_session/demo";

/** The tiles, each page's own question, and when a pass last read Google; `null` where none has. */
export type AccountTiles = TilesView & { questions: AiQuestions | null; googleReadAt: string | null };

/** `null` where the rows could not be read: the row is not drawn, never zeros. */
export const readTiles = cache(async function readTiles(): Promise<AccountTiles | null> {
  const account = await requireSetUpAccount();
  try {
    const [published, answers] = await Promise.all([readPublished(), readAnswers().catch(spare(null))]);
    if (published.pages === null) return null;
    const week = weekStartFor({ at: published.now, zone: account.timeZone });
    // Imported at the call: the stores resolve `@/lib/db`.
    const [stored, visits] = await Promise.all([
      import("@/lib/measure/results-store").then((m) => m.readTileRows({ siteId: account.siteId, domain: account.domain, week })),
      import("@/lib/publish/reads/visits").then((m) => m.readVisits({ siteId: account.siteId, now: published.now })),
    ]);
    // The AI tile's read line stands on these rows: unreadable is the error screen, never no line or 0.
    if (visits === null) return null;
    const view = buildTiles({
      published,
      passes: stored.passes,
      rows: stored.pages,
      visits,
      pageQuestions: answers?.pageQuestions ?? [],
      domain: account.domain,
      gsc: stored.gsc,
      week,
    });
    return view === null ? null : { ...view, questions: aiQuestionsOf(view.ai, stored.passes, stored.pages), googleReadAt: stored.passes.filter((pass) => pass.googleRead).map((pass) => pass.at).sort().at(-1) ?? null };
  } catch (error) {
    return spare(null)(error);
  }
});
