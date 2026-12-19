// Today's word and top-ten tests over the replay's items, 0¢. It goes with those tests: not for merge.
import { writeFileSync, readFileSync } from "node:fs";
import { alreadyCovered, productsOf } from "@/lib/known-content/match";
import { brandTokensOf, clusterKey, liveQuestion, oneQuestion, queryKey, shareATopTen, topTensOf } from "@/lib/opportunities/cluster";
import { canonicalUrl } from "@/lib/measure/page-reading";
import { itemsFor, SITES } from "./same-question";
import { panelSite, storedPayloads } from "../../tests/golden/plan/panel";
export function main(out: string) {
  const all: Record<string, unknown> = {};
  for (const domain of SITES) {
    const items = itemsFor(domain), rk = domain === "reachkit.app";
    const snap = rk ? JSON.parse(readFileSync("scripts/pass/snapshot/e311d494.json", "utf8")) : null;
    const market = rk ? { synonyms: [], notOurMarket: [], rivals: [], ...snap.site.market.current, ...snap.site.market.pending, rivals: snap.site.market.pending.rivals ?? snap.site.market.current.rivals ?? [] } : panelSite(domain).market;
    const brandTokens = rk ? brandTokensOf(snap.scan.report) : panelSite(domain).profile.brandTokens;
    const topTens: Map<string, readonly string[]> = rk
      ? new Map([snap.scan, ...snap.otherScans].flatMap((scan: { report: never }) => [...topTensOf(scan.report)]))
      : new Map([...storedPayloads(domain, "every")].map(([q, { serp }]) => [queryKey(q), serp.organic.slice(0, 10).flatMap((row) => (row.url === undefined ? [] : [canonicalUrl(row.url)]))]));
    const row = (search: string | null, id: string, title: string | null) => ({ id, targetQuery: search, title, clusterKey: null, absorbedQueries: [] }) as never;
    const join = { topTens, market, brandTokens }, joined = oneQuestion(join), twin = liveQuestion(join);
    const names = productsOf(domain, market);
    const pairs: { a: string; b: string; by: string[]; page: boolean }[] = [];
    const t = items.topics;
    for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) {
      const by: string[] = [];
      if (joined(row(t[i]!.search, "x", t[i]!.title), row(t[j]!.search, "y", t[j]!.title))) by.push("oneQuestion");
      const [x, y] = [topTens.get(queryKey(t[i]!.search!)), topTens.get(queryKey(t[j]!.search!))];
      if (x && y && shareATopTen(x, y)) by.push("topTen");
      const [k, l] = [clusterKey(t[i]!.search, brandTokens), clusterKey(t[j]!.search, brandTokens)];
      if (k !== null && k === l) by.push("wordKey");
      if (by.length > 0) pairs.push({ a: t[i]!.id, b: t[j]!.id, by, page: false });
    }
    for (const topic of t) for (const p of items.pages) {
      const by: string[] = [];
      const title = p.title ?? (p.path ?? "").split("/").filter(Boolean).at(-1)?.replace(/-/g, " ") ?? "";
      const known = { source: rk ? "reachkit" : "site", ref: p.id, url: rk ? p.id : `https://${p.id}`, title, headings: [], live: true, publishedAt: null } as never;
      if (alreadyCovered({ query: topic.search, title: topic.title, names }, [known], market) !== null) by.push("alreadyCovered");
      if (rk && twin({ row: row(p.search, p.id, null), url: p.id, publishedAt: new Date(0), title, markdown: "" } as never, row(topic.search, "x", topic.title))) by.push("liveQuestion");
      if (by.length > 0) pairs.push({ a: topic.id, b: p.id, by, page: true });
    }
    all[domain] = pairs;
    console.log(domain, "market", market !== null, "top tens", topTens.size, "pairs", pairs.length);
    for (const p of pairs) console.log("   ", p.a, "=", p.b, `(${p.by.join(",")})`);
  }
  writeFileSync(out, JSON.stringify(all, null, 1));
}
