// scripts/panel/same-question.ts — `npm run panel -- --same-question`: the pass's one same-question judgement run over
// stored searches and pages of unlike businesses (SPEC §6 *One URL per question*). Each input's answers are kept in
// `scripts/panel/evidence/same-question/<domain>.json` by the input's hash, so a replay is 0¢; one whose answer is not
// kept is refused, and only `--live` buys it, inside `--cap-cents`.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { INFERENCE_MAX_OUTPUT_TOKENS } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { costCentsFor } from "@/lib/llm/tiers";
import { canonicalUrl } from "@/lib/measure/page-reading";
import { ASK_BATCH, judgeSameQuestion, oneProduct, SAME_QUESTION_CALL_SITE, sameQuestionInput, type Entry } from "@/lib/opportunities/derive/same-question";
import { productsNamed } from "@/lib/opportunities/derive/topics";
import type { MarketConclusion } from "@/lib/market/infer/types";
import { panelSite, storedEvidence, storedPayloads } from "../../tests/golden/plan/panel";
import { appendSpend } from "../spend-log.mjs";

const DIR = "scripts/panel/evidence/same-question";
const ASKS = 2;
export const SITES = ["reachkit.app", "zunicafe.com", "austinplumbery.com", "baeckerei-hinkel.de"] as const;

type Pair = [string, string];
export interface Kept {
  /** A site with no panel evidence keeps its own pages and topics here. */
  site?: { buyer: string | null; market: MarketConclusion; pages: Entry[]; topics: Entry[] };
  answers: Record<string, Pair[][]>;
}
export interface Items { pages: Entry[]; topics: Entry[]; ask: Set<string>; buyer: string | null; market: MarketConclusion }

const fileOf = (domain: string) => path.join(DIR, `${domain}.json`);
export const keptOf = (domain: string): Kept => (existsSync(fileOf(domain)) ? (JSON.parse(readFileSync(fileOf(domain), "utf8")) as Kept) : { answers: {} });
const pathOf = (url: string) => decodeURIComponent(new URL(url).pathname);

/** A site's live pages and the searches one call asks about: its stored topics, then every search with a stored results
 *  page, then its measured ones by volume, up to one production batch. */
export function itemsFor(domain: string): Items {
  const { site } = keptOf(domain);
  if (site !== undefined) return { ...site, ask: new Set(site.topics.map((topic) => topic.id)) };
  const panel = panelSite(domain), serps = storedPayloads(domain, "every"), rows = storedEvidence(domain);
  const own = new Map<string, Entry>();
  const page = (url: string, title: string | null) => {
    const at = pathOf(url);
    if (new URL(url).hostname.replace(/^www\./, "") !== domain || at.endsWith(".pdf") || at === "/") return;
    const key = canonicalUrl(url), held = own.get(key);
    if (held === undefined || held.title === null) own.set(key, { id: key, search: null, title, path: at });
  };
  for (const { serp } of serps.values()) for (const row of serp.organic) if (row.url !== undefined) page(row.url, row.title ?? null);
  const volumes = new Map<string, number>();
  for (const row of rows) {
    if (row.source.endsWith("/ranked_keywords") && row.cache_key.startsWith(`${domain}|`)) for (const each of (row.payload as unknown as { rows: { url: string }[] }).rows) page(each.url, null);
    if (row.source.endsWith("/keyword_overview") || row.source.endsWith("/keyword_suggestions")) for (const each of (row.payload ?? []) as { keyword: string; searchVolume: number }[]) volumes.set(each.keyword.toLowerCase(), each.searchVolume);
  }
  const measured = [...volumes].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1)).map(([search]) => search);
  const searches = [...new Set([...panel.rows.map((row) => row.target_query!.toLowerCase()), ...serps.keys(), ...measured])].slice(0, ASK_BATCH);
  const topics = searches.map((search) => ({ id: search, search, title: null }));
  return { pages: [...own.values()], topics, ask: new Set(searches), buyer: panel.market.buyer, market: panel.market };
}

export const hashOf = (items: Items): string => createHash("sha256").update(JSON.stringify(sameQuestionInput(items))).digest("hex");
const link = ([a, b]: readonly string[]) => [a, b].sort().join(" = ");

export async function main(a: { live: boolean; sites: readonly string[]; capCents: number; asks?: number }): Promise<number> {
  const asks = a.asks ?? ASKS;
  let spent = 0, failed = false;
  for (const domain of a.sites) {
    const items = itemsFor(domain), hash = hashOf(items), kept = keptOf(domain), answers = (kept.answers[hash] ??= []);
    const worst = costCentsFor("haiku", Math.ceil(JSON.stringify(sameQuestionInput(items)).length / 3), INFERENCE_MAX_OUTPUT_TOKENS[SAME_QUESTION_CALL_SITE]);
    console.log(`\n${domain}: ${items.pages.length} pages, ${items.ask.size} topics asked, ${answers.length} answers kept for ${hash.slice(0, 8)}; a call costs ${worst.toFixed(2)}¢ at most`);
    while (answers.length < asks) {
      if (!a.live) { console.log("  refused: no kept answer, and --live was not given"); break; }
      if (spent + worst > a.capCents) { console.log(`  refused: ${spent.toFixed(2)}¢ spent, and one more call could pass ${a.capCents}¢`); break; }
      // The one request, with no retry that would buy a call the cap did not count.
      const c = { cap: "DEEP", recordFetch: async (call: Parameters<CostContext["recordFetch"]>[0]) => {
        const payload = await call.run(async () => false), cents = call.settleCents?.(payload as never) ?? call.costCents;
        spent += cents;
        appendSpend({ script: "panel", source: SAME_QUESTION_CALL_SITE, cents, domain });
        return { payload, fresh: true, costCents: cents, storedAt: null };
      }, capHit: () => false, spentCents: () => spent, degraded: () => false } as unknown as CostContext;
      const { same, judged } = await judgeSameQuestion(c, items);
      if (judged.size === 0) { console.log("  no answer came back; nothing is kept"); break; }
      answers.push([...same]);
      mkdirSync(DIR, { recursive: true });
      writeFileSync(fileOf(domain), `${JSON.stringify(kept, null, 1)}\n`);
    }
    if (answers.length < asks) { failed = true; continue; }
    const products = (search: string) => productsNamed(search, { market: items.market, rivals: [] });
    const read = answers.map((pairs) => new Set(oneProduct(pairs, { ...items, products }).map(link))), one = read[0]!, two = read[1] ?? one;
    const all = new Set([...one, ...two]), both = [...all].filter((each) => one.has(each) && two.has(each));
    const agreed = all.size === 0 ? 1 : both.length / all.size;
    console.log(`  joined ${one.size} and ${two.size}; the two asks agree on ${Math.round(agreed * 100)}% of ${all.size}`);
    for (const each of all) console.log(`  ${one.has(each) && two.has(each) ? " " : "~"} ${each}`);
    if (agreed < 0.9) failed = true;
  }
  if (a.live) console.log(`\nSpent ${spent.toFixed(2)}¢ of ${a.capCents}¢`);
  return failed ? 1 : 0;
}
