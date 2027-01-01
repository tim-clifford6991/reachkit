// scripts/writing-test/run.ts — five topics, three versions each: A, the live article; B, today's writer on the better
// research; C, the same research, one call that plans and drafts, then each factual sentence read beside its passage.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { DEFAULT_LOCALE, localeOf } from "@/lib/locale/locales";
import { fetchBody } from "@/lib/generate/pipeline/read-page";
import type { ContextPack } from "@/lib/generate/pipeline/pack";
import { namedRivals } from "@/lib/generate/rules/rivals";
import { acceptedValues } from "@/lib/generate/rules/figures";
import { parseMarkup } from "@/lib/markup";
import { parseStoredMarket } from "@/lib/market/infer/stored";
import { main as writeToday, slugOf, type PageSnapshot } from "../page/run";
import { purse } from "./ledger";
import { ask, guardFetch } from "./model";
import { betterResearch, type Asked, type Researched } from "./research";
import { addressed, idsOf, ofHtml, ofMarkdown, unitsOf, withUnit, type Unit } from "./text";

const SITE = "reachkit.app", SITE_ID = "00000000-0000-4000-8000-000000000001";
type Topic = Omit<Asked, "title"> & { slug: string; written: string; does: string };
/** The newest live article of each type on 31 December 2026, fixed before anything was written. */
const TOPICS: readonly Topic[] = [
  { slug: "is-aeo-better-than-seo", search: "is aeo better than seo", type: "question", written: "qa", compares: null, does: "Answers the one question to the end, for the reader's own case." },
  { slug: "how-to-see-ai-visibility", search: "how to see ai visibility", type: "how-to", written: "how_to", compares: null, does: "Gets the task done from this page alone: each step, what shows it worked, what goes wrong and its fix." },
  { slug: "reachkit-vs-profound", search: "reachkit vs profound", type: "comparison with one competitor", written: "listicle", compares: "one", does: "Helps a buyer choose between the two: a table of what decides, whom each suits, and what to check before paying. Says as plainly where the competitor is the better pick." },
  { slug: "top-answer-engine-optimization-strategies-for-ai-products", search: "top answer engine optimization strategies for ai products", type: "method", written: "qa", compares: null, does: "Explains what decides the result, in order of importance, what to do about each, and what to ignore." },
  { slug: "best-ai-search-optimization-platform-for-beginners", search: "best ai search optimization platform for beginners", type: "list of options", written: "listicle", compares: "many", does: "Helps a buyer choose among the options: a table of what decides, each option with whom it suits, and a verdict by reader. Never calls this business the best or #1." },
];

const DRAFT = z.strictObject({ plan: z.strictObject({ reader: z.string(), answer: z.string(), outline: z.array(z.string()), only_us: z.string() }), title: z.string(), description: z.string(), body: z.string() });
const NEED = z.strictObject({ facts: z.array(z.number().int()) });
const CHECK = z.strictObject({ why: z.string(), verdict: z.enum(["keep", "replace", "remove"]), replacement: z.string() });
const LETTER = z.enum(["1", "2", "3"]);
const RANK = z.strictObject({ notes: z.array(z.strictObject({ text: LETTER, helps: z.string(), fails: z.string() })), order: z.array(LETTER), why: z.string() });
const PAIR = z.strictObject({ why: z.string(), better: z.enum(["1", "2", "even"]) });

const DRAFT_TASK =
  "You write one article for a business's own website: first plan it, then draft it from the plan. `plan`: `reader`, who typed `search` and what they must decide or do; `answer`, the answer in two sentences; `outline`, the sections that get them there, each one line, none that repeats another or is there to fill; `only_us`, what this business can say here that no other page can. " +
  "`body` is Markdown without the title: open on the answer, in 40 to 70 words with no heading; then the sections under `##` headings in sentence case. As long as the answer needs, usually 900 to 1500 words. Do what `does` says. " +
  "Facts come only from `sources` (c…, other parties' own words) and `ours` (f…, this business's own words). Every sentence or table row that states one links it as `[a few words of the sentence](c3)`, the id in place of an address, one id or more. Say no more than the passage says: keep its \"up to\", its condition, its plan, its date and whom it is about. What one firm, plan or customer has is not true of all. What `sources` do not hold about a competitor is not mentioned, and never said to be missing. Cheapest, dearest or only is said only of the options on this page, as its own table shows. A figure or an opinion says whose it is in its sentence, and its year where it is over a year old. Where sources differ, follow the one that owns the fact. " +
  "Beyond the facts, do the reader's thinking: what it means for their case, what to do first, a worked example marked as one, a choice made plain. That needs no source; a claim about how the world is does. " +
  "Write to the reader as `reader` in the business's voice (`voice`), \"we\" for the business, plain words, a trade term explained once. Offer the business where it truly helps this reader, once or twice, from `ours`, never first and never as praise. Send the reader to `links` where one answers what comes next, by its full address. Never write about sources, this brief or what the page cannot say; no list of sources, no summary at the end. `neverClaim` is never claimed.";

const CHECK_TASK =
  "A sentence or table row from an article cites `passages`, copied word for word from their pages. Read it beside them and nothing else (and beside `ourOffers`, the business's own list, where the sentence is about the business itself). Does it say more than they do, so that a reader could be misled about a fact, a price, what they get or what they can rely on? " +
  "It does where: an \"up to\", a condition, a plan, a date or a limit fell away; something said in general, or of one firm, plan or study, is said of all, or of another; a price or feature is of another product or plan than the one named; one seller's figure stands for a whole market; something is called missing, only, first, cheapest or fastest and no passage says so of everything it covers; or no passage holds the fact at all. " +
  "`verdict`: `keep` where it says what they say in other words, rounds nothing up, or only adds plain advice, an explanation of a term, or a consequence any reader would accept. Most sentences are right: changing a good one is as bad as missing a wrong one. `replace` where the passages support a corrected sentence: give it whole in `replacement`, changing as little as possible and keeping its links exactly as they are written. `remove` where they support none. `replacement` is empty unless `replace`. `before` is the sentence before it, only to read what \"it\" is. For a table row, `replacement` is the whole row with as many cells.";

const RANK_TASK =
  "Three articles, `1`, `2` and `3`, were written for the person who typed `search`. Read each whole as that person. For each, name what in it helps them most and what fails them most, by its own words. Then `order` them, best first: does it answer what was asked, early and rightly; is there substance they can use, not filler; do its facts stand on whoever owns them; is it honest, about the business behind it too; does it read well. Length alone is worth nothing. No ties.";
const PAIR_TASK =
  "Two articles, `1` and `2`, come up for `search`. Read each whole as the person who typed it. Which one serves them better: the answer they came for, early and right, substance they can use, facts that stand on whoever owns them, honesty, and how it reads? Who publishes it and its length do not count. `even` only where you truly could send them to either.";

interface Plant { topic: string; fault: string; original: string; planted: string }
type Verdict = z.infer<typeof CHECK>;

export async function main(o: { root: string; out: string; capCents: number; stub: boolean; until: string | null }): Promise<number> {
  guardFetch(o.stub);
  const money = purse(o.out, o.capCents, o.stub), c = money.context;
  const file = (slug: string, name: string): string => path.join(o.out, slug, name);
  const save = (slug: string, name: string, value: unknown): void => { mkdirSync(path.join(o.out, slug), { recursive: true }); writeFileSync(file(slug, name), typeof value === "string" ? value : `${JSON.stringify(value, null, 1)}\n`); };
  const held = <T>(slug: string, name: string): T | null => (existsSync(file(slug, name)) ? (JSON.parse(readFileSync(file(slug, name), "utf8")) as T) : null);
  const said = (line: string): void => console.log(`${line}  [${money.spentCents().toFixed(1)}¢]`);

  const snapshotFile = path.join(o.out, "snapshot.json"), snapshot = JSON.parse(readFileSync(snapshotFile, "utf8")) as PageSnapshot;
  const stored = parseStoredMarket(snapshot.market), locale = localeOf(snapshot.site?.country, snapshot.site?.language) ?? DEFAULT_LOCALE;
  const rivals = namedRivals((stored.current?.rivals ?? []).map((rival) => rival.domain), stored.current).slice(0, 4);
  const site = { id: SITE_ID, domain: SITE, name: "ReachKit", what: stored.current?.job ?? "", locale, livePages: (snapshot.written ?? []).flatMap((page) => page.question ?? []) };
  const live = (topic: Topic): string => readFileSync(path.join(o.out, "live", `${topic.slug}.html`), "utf8");
  const titleOf = (topic: Topic): string => parseMarkup(live(topic))?.querySelector("h1")?.text.trim() ?? topic.search;

  // Research, once a topic, for both new versions.
  const researched = new Map<string, Researched>();
  await Promise.all(TOPICS.map(async (topic) => {
    const got = held<Researched>(topic.slug, "research.json") ?? (await betterResearch(c, { ...topic, title: titleOf(topic) }, { ...site, rivals: topic.compares === "one" ? rivals.filter((rival) => topic.search.includes((rival.name ?? "").toLowerCase())) : topic.compares === "many" ? rivals : [] }));
    save(topic.slug, "research.json", got);
    researched.set(topic.slug, got);
    said(`research ${topic.slug}: ${got.research.facts.length} facts, ${got.rounds.length} rounds, ${got.rounds.at(-1)!.strong.length} strong, best page ${got.best?.url ?? "none"}`);
  }));
  for (const [slug, got] of researched) if (got.research.facts.length === 0) throw new Error(`${slug}: no facts were read`);
  if (o.until === "research") return 0;

  // B: today's writer. C: one call that plans and drafts, from the same facts.
  for (const topic of TOPICS) {
    const { research, question } = researched.get(topic.slug)!, dir = path.join(o.out, topic.slug);
    if (held(topic.slug, "B.done.json") === null) {
      const cache = path.join(o.root, ".review/page/packs", `${SITE}.${topic.written}.${slugOf(question)}.json`);
      mkdirSync(path.dirname(cache), { recursive: true });
      writeFileSync(cache, JSON.stringify({ research, researchCents: 0 }));
      const code = await writeToday({ root: o.root, site: SITE, type: topic.written, topic: question, look: [], fresh: false, packOnly: false, outDir: dir, capCents: o.capCents, snapshotFile, title: question === topic.search ? titleOf(topic) : question, ledger: { rows: money.rows, spentCents: money.spentCents, contextFor: () => c } });
      if (!existsSync(file(topic.slug, `${topic.written}.md`))) throw new Error(`${topic.slug}: version B was not written`);
      save(topic.slug, "B.done.json", { stopped: code !== 0 });
      said(`B ${topic.slug}: ${code === 0 ? "passed today's checks" : "written, stopped by today's checks"}`);
    }
    if (held(topic.slug, "C.draft.json") === null) {
      const pack = held<ContextPack>(topic.slug, `${topic.written}.pack.json`)!;
      const draft = await ask(c, {
        step: "draft", tier: "writer", most: 9000, schema: DRAFT, task: DRAFT_TASK,
        input: {
          search: question, does: topic.does, today: new Date().toISOString().slice(0, 10), title: titleOf(topic),
          business: { name: site.name, does: site.what, soldTo: stored.current?.buyer, offers: pack.profile?.knowledge?.offerings }, voice: pack.business.voice, neverClaim: pack.neverClaim,
          sources: research.facts.map((fact, at) => ({ id: `c${at + 1}`, passage: fact.passage, page: fact.title, url: fact.url, publisher: fact.judged?.source, date: fact.ageAt ?? fact.publishedAt ?? null, ...(fact.product === undefined ? {} : { product: fact.product, plan: fact.plan ?? null }) })),
          ours: pack.facts.map((fact, at) => ({ id: `f${at + 1}`, passage: fact.passage, url: fact.url })),
          links: pack.links.map((link) => ({ url: link.url, about: link.label })), livePages: pack.pages.map((page) => page.question),
        },
      });
      if (draft === null) throw new Error(`${topic.slug}: version C was not written`);
      save(topic.slug, "C.draft.json", draft);
      save(topic.slug, "C.units.json", unitsOf(draft.body));
      said(`C ${topic.slug}: drafted, ${unitsOf(draft.body).length} sentences and rows`);
    }
  }

  // The faults are planted by hand in copies of the drafts, so each is known to be false.
  const plantsFile = path.join(o.out, "plants.json");
  if (!existsSync(plantsFile) && !o.stub) { said(`The drafts are written. Plant the faults in ${plantsFile} and run this again.`); return 0; }
  const plants = existsSync(plantsFile) ? (JSON.parse(readFileSync(plantsFile, "utf8")) as Plant[]) : [];

  // The sentence check.
  const results: { topic: string; changed: { was: string; verdict: Verdict; used: string }[]; read: number; unread: number; plants: (Plant & { verdict: Verdict | null })[] }[] = [];
  for (const topic of TOPICS) {
    const { research } = researched.get(topic.slug)!, pack = held<ContextPack>(topic.slug, `${topic.written}.pack.json`)!, draft = held<z.infer<typeof DRAFT>>(topic.slug, "C.draft.json")!;
    const source = (id: string) => (id.startsWith("c") ? research.facts[Number(id.slice(1)) - 1] : pack.facts[Number(id.slice(1)) - 1]);
    const units = unitsOf(draft.body), loose = units.filter((unit) => unit.ids.length === 0);
    const need = loose.length === 0 ? null : await ask(c, {
      step: "need", tier: "research", most: 1500, schema: NEED,
      task: "From an article's sentences that cite nothing, give in `facts` the numbers of those that state a checkable fact about the world, a product, a price, or the business behind the article. Not advice, a definition of a word, a question, an example marked as one, or a consequence drawn for the reader.",
      input: { sentences: loose.map((unit, at) => ({ number: at + 1, heading: unit.heading, sentence: unit.text })) },
    });
    const claims = units.filter((unit) => unit.ids.length > 0 || need?.facts.includes(loose.indexOf(unit) + 1) === true);
    const read = (unit: Unit, text: string): Promise<Verdict | null> => ask(c, {
      step: "check", tier: "research", most: 1200, schema: CHECK, task: CHECK_TASK,
      input: {
        heading: unit.heading, before: unit.before, sentence: text,
        // What the business sells and charges, as the writer was given it: a sentence about us may rest on it.
        ...(unit.ids.some((id) => id.startsWith("c")) && !unit.ids.some((id) => id.startsWith("f")) ? {} : { ourOffers: (pack.profile?.knowledge?.offerings ?? []).slice(0, 2).map(({ name, prices, features }) => ({ name, prices, features })) }),
        passages: (unit.ids.length > 0 ? idsOf(text) : unit.inSection).flatMap((id) => { const from = source(id); return from === undefined ? [] : [{ id, page: "title" in from ? from.title : site.name, url: from.url, date: "ageAt" in from ? (from.ageAt ?? null) : null, ...("product" in from ? { product: from.product, plan: from.plan ?? null } : {}), says: from.passage }]; }),
      },
    });
    const verdicts = await inTurns(claims, 6, (unit) => read(unit, unit.text));
    const planted = await inTurns(plants.filter((plant) => plant.topic === topic.slug), 6, async (plant) => {
      const unit = units.find((each) => each.text === plant.original);
      if (unit === undefined) throw new Error(`${topic.slug}: "${plant.original}" is not a sentence of the draft`);
      return { ...plant, verdict: await read({ ...unit, ids: idsOf(plant.planted) }, plant.planted) };
    });
    let body = draft.body;
    const changed = claims.flatMap((unit, at) => {
      const verdict = verdicts[at];
      if (verdict == null || verdict.verdict === "keep") return [];
      // The checks in code stand after it: a replacement may bring no address and no figure its passages lack.
      const words = unit.inSection.map((id) => source(id)?.passage ?? "").join(" "), known = new Set([...acceptedValues(words), ...acceptedValues(unit.text)]);
      const sound = verdict.verdict === "replace" && verdict.replacement.trim() !== "" && idsOf(verdict.replacement).every((id) => unit.inSection.includes(id)) && [...acceptedValues(ofMarkdown(verdict.replacement))].every((figure) => known.has(figure));
      const used = sound ? verdict.replacement.trim() : "";
      body = withUnit(body, unit.text, used);
      return [{ was: unit.text, verdict, used }];
    });
    results.push({ topic: topic.slug, changed, read: claims.length, unread: verdicts.filter((verdict) => verdict === null).length, plants: planted });
    const urlOf = (id: string): string | undefined => source(id)?.url;
    save(topic.slug, "C.before-check.md", `# ${draft.title}\n\n${addressed(draft.body, urlOf)}\n`);
    save(topic.slug, "C.md", `# ${draft.title}\n\n${addressed(body, urlOf)}\n`);
    said(`check ${topic.slug}: ${claims.length} read, ${changed.length} changed, ${planted.filter((plant) => plant.verdict !== null && plant.verdict.verdict !== "keep").length} of ${planted.length} planted faults caught`);
  }
  writeFileSync(path.join(o.out, "check.json"), `${JSON.stringify(results, null, 1)}\n`);

  // Every text in one form, with no version named to its reader.
  const judged: { topic: string; reads: { order: string[]; why: string; notes: unknown }[]; best: { version: string; first: string; better: string; why: string }[] }[] = [];
  for (const topic of TOPICS) {
    const { best } = researched.get(topic.slug)!, page = best === null ? null : await fetchBody(best.url).catch(() => null);
    const today = readFileSync(file(topic.slug, `${topic.written}.md`), "utf8").replace(/^\*Title: .*\n\n\*.*\*\n/m, "").replace(/\n---\n\n\*Buyer questions, stored.*\n/, "\n## Questions buyers ask\n").replace(/^\*\*(.+\?)\*\*$/gm, "### $1");
    const texts: Record<string, string> = { A: ofHtml(live(topic)), B: ofMarkdown(today), C: ofMarkdown(readFileSync(file(topic.slug, "C.md"), "utf8")) };
    if (held(topic.slug, "best.json") === null && page !== null) save(topic.slug, "best.json", { url: best!.url, text: ofHtml(page.html).split(" ").slice(0, 4000).join(" ") });
    const rival = held<{ url: string; text: string }>(topic.slug, "best.json");
    for (const [version, text] of Object.entries(texts)) save(topic.slug, `${version}.read.md`, text);
    if (rival !== null) save(topic.slug, "best.read.md", `<!-- ${rival.url} -->\n${rival.text}`);

    const at = TOPICS.indexOf(topic), turned = ["A", "B", "C"].map((_, seat) => ["A", "B", "C"][(seat + at) % 3]!);
    const reads: { order: string[]; why: string; notes: unknown[] }[] = [];
    // Two orders, the second the first in reverse; a third only where they part on which is better than today's.
    for (const seats of [turned, [...turned].reverse(), [turned[1]!, turned[0]!, turned[2]!]]) {
      if (reads.length === 2 && ["B", "C"].every((version) => new Set(reads.map((read) => read.order.indexOf(version) < read.order.indexOf("A"))).size === 1) && new Set(reads.map((read) => read.order.indexOf("C") < read.order.indexOf("B"))).size === 1) break;
      const got = await ask(c, { step: "rank", tier: "writer", most: 2500, schema: RANK, task: RANK_TASK, input: { search: topic.search, articles: seats.map((version, seat) => ({ text: String(seat + 1), article: texts[version] })) } });
      if (got !== null && new Set(got.order).size === 3) reads.push({ order: got.order.map((seat) => seats[Number(seat) - 1]!), why: got.why, notes: got.notes.map((note) => ({ ...note, text: seats[Number(note.text) - 1] })) });
    }
    const against: { version: string; first: string; better: string; why: string }[] = [];
    for (const version of rival === null ? [] : ["C", "B", "A"]) {
      for (const pair of [[version, "best"], ["best", version]]) {
        const got = await ask(c, { step: "pair", tier: "research", most: 1500, schema: PAIR, task: PAIR_TASK, input: { search: topic.search, articles: pair.map((each, seat) => ({ text: String(seat + 1), article: each === "best" ? rival!.text : texts[each] })) } });
        if (got !== null) against.push({ version, first: pair[0]!, better: got.better === "even" ? "even" : pair[Number(got.better) - 1]!, why: got.why });
      }
    }
    judged.push({ topic: topic.slug, reads, best: against });
    said(`judged ${topic.slug}: ${reads.map((read) => read.order.join(">")).join(" ")} · against the best page ${against.map((each) => `${each.version}:${each.better}`).join(" ")}`);
  }
  writeFileSync(path.join(o.out, "judged.json"), `${JSON.stringify(judged, null, 1)}\n`);
  said("Done.");
  return 0;
}

/** `work` on every item, a few at a time, answers in the items' order. */
async function inTurns<T, R>(items: readonly T[], width: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let at = 0; at < items.length; at += width) out.push(...(await Promise.all(items.slice(at, at + width).map(work))));
  return out;
}
