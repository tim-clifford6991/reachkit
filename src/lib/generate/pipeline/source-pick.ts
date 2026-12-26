// SPEC §7 *Strong, recent sources*: which results of a page's own searches are read, judged from what the results page
// shows. A call that fails or picks nothing leaves the results in their search order; it never stops a page.
import { z } from "zod";
import { RESEARCH } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { hostOf } from "@/lib/host";
import { llm } from "@/lib/llm";
import type { Locale } from "@/lib/locale/locales";
import type { SerpOrganicRow } from "@/lib/vendors/dataforseo/types";
import { bySite } from "./source-tier";

const SCHEMA = z.strictObject({ read: z.array(z.number().int()) });

const TASK =
  "Each of `results` is a search result for a page that answers `search`. Give `read`: the numbers of at most three results to read for the page's sources, best first, judged from each one's title, site and snippet. " +
  "Pick the results most likely to state first-hand a fact the page needs on what `search` asks, whoever publishes them; the subject's own source (its official guide, the original study, its maker's documentation) comes before any page that sells on it or retells it, and so does the page of whoever made the change `search` asks about, which a `snippet` opening \"Linked by\" may show, also where two of its pages are picked. Among the rest prefer different sites. A page on another meaning of the words is no source.";

/** Up to `RESEARCH.looks` results to read, by the picking call; where it fails or picks none, the first in today's order, each site's first before its second. */
export async function pickSources<T extends SerpOrganicRow>(c: CostContext, a: { locale: Locale; search: string; results: readonly T[] }): Promise<T[]> {
  const fallback = bySite(a.results).slice(0, RESEARCH.looks);
  if (a.results.length <= 1) return fallback;
  const answer = await llm(c, {
    site: "generate.source_pick",
    tier: "haiku",
    locale: a.locale,
    schema: SCHEMA,
    input: { task: TASK, search: a.search, results: a.results.map((row, at) => ({ result: at + 1, title: row.title, site: hostOf(row.url), ...(row.snippet === undefined ? {} : { snippet: row.snippet.slice(0, 240) }) })) },
  });
  const picked = answer.kind === "unmeasured" ? [] : [...new Set(answer.value.read)].flatMap((at) => a.results[at - 1] ?? []).slice(0, RESEARCH.looks);
  console.log(JSON.stringify({ event: "draft_sources_picked", search: a.search, results: a.results.length, picked: picked.map((row) => row.url), fallback: picked.length === 0 }));
  return picked.length === 0 ? fallback : picked;
}
