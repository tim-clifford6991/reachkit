// SPEC §7 *A fact the business changed*: a competitor's own page, read again once a pass, against the live pages that link it.
// Code picks the lines that speak of that competitor, one call names each value its page now gives otherwise, and code
// swaps a value that page states word for word. A second call then reads the changed lines against that page: anything but
// a clear yes, no answer among them, and the page stays as it is and the owner is told why.
import { z } from "zod";
import { FACT_CHANGE_CALL, FACT_CHANGE_CALLS, INFERENCE_TIMEOUT_MS, RIVAL_CHANGE } from "@/lib/config/constants";
import { withCostContext, type CostContext } from "@/lib/costs";
import { DRAFT_POLICY_VERSION } from "@/lib/generate/cost";
import { waitingVersion } from "@/lib/generate/edit-live";
import { urlKey } from "@/lib/generate/links/select";
import { PRICE_RE } from "@/lib/generate/price";
import { fetchPage, RESEARCH_READ_SOURCE, type ReadPage } from "@/lib/generate/pipeline/read-page";
import { checkGrounding } from "@/lib/generate/rules/grounding";
import { namedRivals, rivalsNamedIn, type NamedRival } from "@/lib/generate/rules/rivals";
import { linksOf, renderOf } from "@/lib/generate/rules/text";
import type { DraftRow } from "@/lib/generate/store";
import { hostOf } from "@/lib/host";
import type { Locale } from "@/lib/locale/locales";
import { googleRead, readingOf } from "@/lib/measure/page-reading";
import { opsEventRead, replaceOpsEvent } from "@/lib/ops/events";
import { escapeRegExp } from "@/lib/regexp";
import type { PageOutcome } from "./correct";
import { hash, type FactChange } from "./detect";
import type { LiveWords, Mention, Place, Whose } from "./match";
import { claimSets, pageRow, rivalPagesCorrected, setPages, setsHeld, spentOn, storePages } from "./store";

const JUDGE = [
  "Each entry of `claims` is a passage about the company `competitor` from an article on someone else's website. `theirs` is what that company's own page says today. `ended` are sentences the page held when the article was written and has not held on its last two reads: what they say is over.",
  "Judge each passage by itself. Leave it out where it still holds or where `theirs` says nothing of it, which is the usual result: silence is never a change.",
  "Name it as `changed` only where `theirs` gives another value for the very same thing: the same plan, the same billing period, the same currency, the same count. Give `old`, the value as the passage writes it, copied exactly; `new`, the value of `theirs` that takes its place, written the way the passage writes it; and `quote`, the words of `theirs` that state it, copied exactly. One entry for each value.",
  "Name it as `over` only where a sentence of `ended` shows that what the passage says is over. Give that sentence as `quote`, and leave `old` and `new` empty.",
  "What a passage says about any other company, or about the business that wrote it, is never judged.",
].join(" ");

const VERDICTS = z.strictObject({ found: z.array(z.strictObject({ i: z.number().int(), verdict: z.enum(["changed", "over"]), old: z.string(), new: z.string(), quote: z.string() })) });
type Finding = z.infer<typeof VERDICTS>["found"][number];

const CHECK = [
  "An article on the website of `business` states facts about other companies. A program is about to change some of its lines, because the page `theirs` of the company `competitor` gives a new value. `changes` holds each such line `before` and `after`. `rest` holds the article's other lines that may speak of `competitor` or hold the same value.",
  "Say whether the article would be right. It is right only if all of this holds:",
  "each changed value belongs to `competitor`, never to `business` or another company, and to the very thing `theirs` gives the new value for: the same plan, the same billing period and way of billing, the same currency, the same count;",
  "nothing else in a changed line became untrue or no longer fits the new value;",
  "a link beside a changed value leads to a page of `competitor`;",
  "no line of `rest` still states the old value for the same thing.",
  "Where you cannot tell, it is not right. Give `problem` in a few words, empty where it is right.",
].join(" ");

const CHECKED = z.strictObject({ right: z.boolean(), problem: z.string() });

/** One line of a live page, whether it speaks of the competitor, and the line below what says whose it is: the headings over
 *  a line that does not name the competitor, a table row's first row, an answer's question. */
interface Line {
  place: Place;
  text: string;
  theirs: boolean;
  shown: string;
}

const NUMBER_RE = /\d+(?:[.,]\d+)*/g;
const numbersIn = (text: string): string[] => text.match(NUMBER_RE) ?? [];
const plain = (text: string): string => text.replace(/\*\*/g, "").replace(/\s+/g, " ").trim().toLowerCase();
const SIGNS: Readonly<Record<string, string>> = { usd: "$", eur: "€", gbp: "£" };
const currencyOf = (text: string): string => (text.match(/[£$€]|usd|eur|gbp/gi) ?? []).map((mark) => SIGNS[mark.toLowerCase()] ?? mark).join("");
/** A figure however it is written: "1,200" and "1200", "29" and "29.00". */
const amountOf = (figure: string): string => figure.replace(/[.,](?=\d{3}(?!\d))/g, "").replace(/[.,]00?$/, "").replace(",", ".");

/** A live page's lines: each speaks of the competitor where it names it, or the heading over it does. */
export function linesOf(words: LiveWords, theirs: (text: string) => boolean): Line[] {
  let under = false, heads: string[] = [], columns: string | null = null;
  const depth = (text: string) => /^#*/.exec(text)![0].length;
  const line = (place: Place, text: string): Line => {
    const own = theirs(renderOf(text)), level = place === "body" ? depth(text) : 0, row = place === "body" && text.startsWith("|");
    if (level > 0) [under, heads] = [own, heads.filter((head) => depth(head) < level)];
    const shown = [...(own ? [] : heads), ...(row && columns !== null ? [columns] : []), text].join("\n");
    if (level > 0) heads = [...heads, text];
    columns = row ? (columns ?? text) : null;
    return { place, text, theirs: own || under, shown };
  };
  const body = words.body.split("\n").map((text) => text.trim()).filter((text) => text !== "" && !text.startsWith(":::") && !/^\|[\s|:-]+$/.test(text)).map((text) => line("body", text));
  const alone = (place: Place, text: string, asked: string[] = []): Line => {
    [under, heads, columns] = [false, asked, null];
    return line(place, text);
  };
  const faq = words.faq.flatMap(({ question, answer }) => [alone("question", question), alone("answer", answer, [question])]);
  return [...body, ...faq, ...(["title", "heading", "description"] as const).flatMap((place) => (words[place] ? [alone(place, words[place])] : []))];
}

/** Why code refuses a named change, or `null` for one it makes. */
function refused(one: Finding, line: string, theirs: string): string | null {
  if (one.verdict === "over") return "over";
  if (one.old === "" || timesIn(line, one.old) === 0) return "old not in the line";
  if (one.new === "" || one.old === one.new) return "no new value";
  if (one.quote === "" || !plain(theirs).includes(plain(one.quote))) return "quote not theirs";
  const said = numbersIn(one.quote), next = numbersIn(one.new);
  if (next.length === 0) return "no figure";
  if (next.some((value) => !said.includes(value))) return "figure not in the quote";
  return numbersIn(one.old).every((value) => said.includes(value)) ? "old still stands" : null;
}

/** The new value in the page's own words, or `null` where the two differ in more than their figures. */
function inOurWords(old: string, now: string): string | null {
  const shape = (text: string) => plain(text.replace(NUMBER_RE, "#")), next = numbersIn(now);
  let at = 0;
  return shape(old) === shape(now) ? old.replace(NUMBER_RE, () => next[at++]!) : null;
}

/** A value as it stands whole: "£15" is not in "£159", nor "7 engine" in "17 engines". */
const whole = (value: string): string => `(?<![\\p{L}\\d]|\\d[.,])${escapeRegExp(value)}(?![\\p{L}\\d]|[.,]\\d)`;
const timesIn = (text: string, value: string): number => text.match(new RegExp(whole(value), "gu"))?.length ?? 0;

interface Change {
  old: string;
  now: string;
  quote: string;
  was: string;
}

/** What one answer makes of a page: each value to change, each named line as it then stands, and the page's other lines that
 *  speak of the competitor, hold an old figure or, beside a changed price, give any price (`rest`), or why the page is left. `sums` are amounts worked out from an old value. */
export function judged(lines: readonly Line[], found: readonly Finding[], theirs: string, sums: readonly string[] = []): { held: string } | { changes: Change[]; lines: { line: Line; text: string }[]; rest: string[] } {
  const claims = lines.filter((line) => line.theirs), values = new Map<string, Change & { at: Set<Line> }>();
  for (const one of found) {
    const line = claims[one.i], why = line === undefined ? "no such line" : refused(one, line.text, theirs), now = inOurWords(one.old, one.new), held = values.get(one.old);
    if (line === undefined || why !== null || now === null) return { held: why ?? "other words" };
    if (held !== undefined && held.now !== now) return { held: "two new values" };
    values.set(one.old, held ?? { old: one.old, now, quote: one.quote, was: line.text, at: new Set() });
    values.get(one.old)!.at.add(line);
  }
  const all = [...values.values()].sort((x, y) => y.old.length - x.old.length);
  // Swapped in one go, so a price that became another plan's old one is not changed twice.
  const after = (line: Line): string => {
    const mine = all.filter((value) => value.at.has(line));
    return mine.length === 0 ? line.text : line.text.replace(new RegExp(mine.map((value) => whole(value.old)).join("|"), "gu"), (old) => values.get(old)!.now);
  };
  const changed = claims.map((line) => ({ line, text: after(line) })).filter(({ line, text }) => text !== line.text);
  // The correction finds a line by its words and changes every copy, so each copy must be one the answer named.
  if (changed.some(({ line, text }) => lines.some((each) => each.text.includes(line.text) && (each.text !== line.text || after(each) !== text)))) return { held: "unclear which line" };
  if (lines.some((line) => sums.some((sum) => timesIn(line.text, sum) > 0))) return { held: "a sum of the old value" };
  const gone = new Set(all.flatMap((value) => numbersIn(value.old).map(amountOf))), priced = all.some((value) => PRICE_RE.test(value.old));
  const rest = lines.filter((line) => !changed.some((each) => each.line === line) && (line.theirs || (priced && PRICE_RE.test(line.text)) || numbersIn(line.text).some((value) => gone.has(amountOf(value))))).map((line) => line.shown);
  return { changes: all.map(({ old, now, quote, was }) => ({ old, now, quote, was })), lines: changed, rest };
}

/** What the second read is asked of a page's changed lines. */
export const askedOf = (business: string, competitor: string, theirs: string, { lines, rest }: { lines: readonly { line: Line; text: string }[]; rest: string[] }) => ({
  task: CHECK, business, competitor, theirs, changes: lines.map(({ line, text }) => ({ before: line.shown, after: `${line.shown.slice(0, line.shown.length - line.text.length)}${text}` })), rest,
});

/** Why a page may not go live as changed, or `null` for a clear yes alone: a failed, refused or cut-off call is no yes. */
export async function problemWith(purse: CostContext, input: ReturnType<typeof askedOf>): Promise<string | null> {
  if (JSON.stringify(input).length > FACT_CHANGE_CALL.longest) return "too long for the second read";
  const { llm } = await import("@/lib/llm");
  const answer = await llm(purse, { site: "generate.fact_change", tier: "sonnet", schema: CHECKED, input }).catch(() => null);
  if (answer === null || answer.kind === "unmeasured") return "the second read gave no answer";
  const problem = answer.value.problem.replace(/\s+/g, " ").trim();
  return answer.value.right && problem === "" ? null : problem.slice(0, RIVAL_CHANGE.why) || "the second read was not sure";
}

/** A competitor's page as it reads now, off the network and never from an earlier pass: one read an address and pass. */
async function readNow(cost: CostContext, url: string): Promise<ReadPage | null> {
  const row = await cost.recordFetch<ReadPage | []>({ source: RESEARCH_READ_SOURCE, cacheKey: url, freshnessDays: 0, sameScan: true, costCents: 0, run: async () => (await fetchPage(url)) ?? [] });
  return "skipped" in row || Array.isArray(row.payload) || hostOf(row.payload.url) !== hostOf(url) ? null : row.payload;
}

const wordsOf = (page: ReadPage): string => (page.rest === undefined ? page.text : `${page.text} ${page.rest}`);
const isOn = (url: string, domain: string): boolean => hostOf(url) === domain || hostOf(url).endsWith(`.${domain}`);

/** A live page ReachKit may still change. */
export interface LivePage {
  url: string;
  live: { draft: DraftRow; publishedAt: Date; reading?: unknown };
  meta: Record<string, unknown>;
  words: LiveWords;
  /** The pair the page was written for. */
  locale: Locale;
}

interface Stored { url: string; passage: string; product?: string; sums?: string[] }

/** The passages a page was written from, and the competitors it may name, each with its name. */
function storedOf(meta: Record<string, unknown>, site: readonly string[], own: string): { claims: Stored[]; rivals: NamedRival[] } {
  const pack = (meta.pack ?? {}) as { claims?: unknown; products?: { domain: string; name?: string }[]; business?: { rivals?: string[]; market?: { rivals?: unknown } | null } };
  const pool = Array.isArray(pack.claims) && pack.claims.length > 0 ? pack.claims : meta.marketFacts;
  const claims = (Array.isArray(pool) ? (pool as Partial<Stored>[]) : []).filter((claim): claim is Stored => typeof claim?.url === "string" && typeof claim.passage === "string");
  const products = pack.products ?? [], market = pack.business?.market?.rivals;
  const rivals = namedRivals([...(pack.business?.rivals ?? site), ...claims.flatMap((claim) => claim.product ?? []), ...products.map((product) => product.domain)], { rivals: [...products.filter((product) => product.name !== undefined), ...(Array.isArray(market) ? market : [])] });
  return { claims, rivals: rivals.filter((rival) => rival.domain !== own) };
}

/** Keeps why a page was left as an operations event, and tells the owner once for each live version. */
async function hold(siteId: string, page: LivePage, rival: NamedRival, why: string): Promise<void> {
  const code = hash([page.url, rival.domain]), read = { draftId: page.live.draft.id, url: page.url, competitor: rival.domain, why };
  console.log(JSON.stringify({ event: "rival_change_held", siteId, ...read }));
  const told = (await opsEventRead("rival_change_held", siteId, code))?.draftId === read.draftId;
  await replaceOpsEvent("rival_change_held", siteId, code, read);
  if (!told) await (await import("@/lib/mail/ops/incident")).tellOwner("rival-change-held", [code]);
}

interface Step {
  siteId: string;
  scanId: string;
  pages: readonly LivePage[];
  /** The live versions another version was already made from. */
  waiting: ReadonlySet<string>;
  rivals: readonly string[];
  whose: Whose;
  untilMs: number;
  /** The calls this pass has already bought. */
  bought: number;
  opened: Date;
  correct: (page: LivePage, changes: readonly FactChange[], mentions: readonly Mention[], priorCents: number) => Promise<PageOutcome>;
}

/** Each live page that links a competitor's own page, the least seen first, corrected for what that page now gives
 *  otherwise: one competitor a page and `RIVAL_CHANGE.pages` pages a pass. Returns the pages its time ran out before. */
export async function correctRivalFacts(a: Step): Promise<number> {
  const seen = (page: LivePage) => googleRead(readingOf(page.live.reading)?.google)?.impressions ?? 0;
  let bought = a.bought, room = RIVAL_CHANGE.pages - (await rivalPagesCorrected(a.siteId, a.scanId)), left = 0;
  const mayBuy = () => ++bought <= FACT_CHANGE_CALLS;
  await withCostContext({ scanId: a.scanId, cap: "WEEK", policyVersion: DRAFT_POLICY_VERSION, rollUp: "none", activity: "weekly" }, async (cost) => {
    const purse: CostContext = { ...cost, recordFetch: (call) => cost.recordFetch({ ...call, mayBuy }) };
    for (const page of [...a.pages].sort((x, y) => seen(x) - seen(y))) {
      if (room <= 0) return;
      const linked = new Set([page.words.body, ...page.words.faq.map((pair) => pair.answer)].flatMap(linksOf).map(urlKey));
      const { claims, rivals } = storedOf(page.meta, a.rivals, a.whose.domain);
      const cited = rivals.map((rival) => ({ rival, stored: claims.filter((claim) => isOn(claim.url, rival.domain) && linked.has(urlKey(claim.url))) })).filter(({ stored }) => stored.length > 0);
      if (cited.length === 0) continue;
      if (Date.now() > a.untilMs) {
        left++;
        continue;
      }
      const held = await setsHeld(a.siteId, page.live.draft.opportunity_id);
      if (held.open || a.waiting.has(page.live.draft.id) || (await waitingVersion(a.siteId, page.live.draft.id)) !== null) continue;
      for (const { rival, stored } of cited) {
        // One page that cannot be judged leaves the rest to be.
        const done = await one(cost, purse, page, rival, stored, held.stopped).catch((error: unknown) => {
          console.warn(JSON.stringify({ event: "rival_change_failed", siteId: a.siteId, url: page.url, error: error instanceof Error ? error.message : String(error) }));
          return "none" as const;
        });
        if (done === "none") continue;
        if (done === "corrected") room--;
        else left++;
        break;
      }
    }
  });
  return left;

  /** Whether the page got a version for what this competitor changed; `late` where its call no longer fits in the step's time. */
  async function one(cost: CostContext, purse: CostContext, page: LivePage, rival: NamedRival, stored: readonly Stored[], stopped: ReadonlySet<string>): Promise<"corrected" | "none" | "late"> {
    const reads = (await Promise.all([...new Map(stored.map((claim) => [urlKey(claim.url), claim.url])).values()].map(async (url) => ({ url, page: await readNow(cost, url) })))).flatMap((read) => (read.page === null ? [] : [{ url: read.url, page: read.page }]));
    const readOf = (claim: Stored) => reads.find((read) => urlKey(read.url) === urlKey(claim.url))?.page;
    const moved = stored.filter((claim) => { const now = readOf(claim); return now !== undefined && checkGrounding({ grounded: { passage: claim.passage, url: claim.url, readAt: new Date(now.readAt) }, sourceText: wordsOf(now) }) !== null; });
    if (moved.length === 0) return "none";
    const lines = linesOf(page.words, (text) => rivalsNamedIn(text, [rival]).length > 0);
    const input = { task: JUDGE, competitor: rival.name ?? rival.domain, theirs: reads.map((read) => wordsOf(read.page).slice(0, Math.floor(RIVAL_CHANGE.chars / reads.length))).join("\n"), claims: lines.filter((line) => line.theirs).map((line, i) => ({ i, text: line.text })) };
    if (input.claims.length === 0 || JSON.stringify(input).length > FACT_CHANGE_CALL.longest) return "none";
    // Both calls or neither: a change the second read cannot be asked about is never made.
    if (bought + 2 > FACT_CHANGE_CALLS) return "none";
    if (Date.now() + 2 * INFERENCE_TIMEOUT_MS.sonnet > a.untilMs) return "late";
    const { llm } = await import("@/lib/llm");
    const answer = await llm(purse, { site: "generate.fact_change", tier: "sonnet", schema: VERDICTS, locale: page.locale, input });
    if (answer.kind === "unmeasured" || answer.value.found.length === 0) return "none";
    const verdict = judged(lines, answer.value.found, input.theirs, moved.flatMap((claim) => claim.sums ?? []));
    if ("held" in verdict) return (await hold(a.siteId, page, rival, verdict.held), "none");
    const sets = new Map<string, FactChange>();
    for (const change of verdict.changes) {
      const source = reads.find((read) => plain(wordsOf(read.page)).includes(plain(change.quote))) ?? reads[0]!, now = numbersIn(change.now);
      // By its currency and the figures that moved, so one change is one stop however a page words it.
      const moves = numbersIn(change.old).flatMap((value, at) => (value === now[at] ? [] : [`${amountOf(value)}>${amountOf(now[at]!)}`])), key = hash([a.siteId, rival.domain, "rival", currencyOf(change.old), ...moves]), held = sets.get(key);
      sets.set(key, held === undefined ? { key, kind: "rival", unit: "", old: [change.old], was: change.was, now: change.quote, url: source.url, readAt: source.page.readAt } : { ...held, old: [...held.old, change.old] });
    }
    const changes = [...sets.values()];
    const before = await setPages(a.siteId, changes.map((change) => change.key)), on = (key: string) => before.get(key)?.find((row) => row.url === page.url);
    // The customer's no to a change holds on every page of the site.
    if (changes.some((change) => stopped.has(change.key) || before.get(change.key)?.some((row) => row.pressed !== undefined) || spentOn(on(change.key), a.scanId))) return "none";
    const problem = await problemWith(purse, askedOf(a.whose.name ?? a.whose.domain, input.competitor, input.theirs, verdict));
    if (problem !== null) return (await hold(a.siteId, page, rival, problem), "none");
    // The longest line first, so one line inside another is not taken for it.
    const mentions = [...verdict.lines].sort((x, y) => y.line.text.length - x.line.text.length).map(({ line, text }): Mention => ({ place: line.place, text: line.text, set: (changes.find((change) => change.old.some((old) => timesIn(line.text, old) > 0)) ?? changes[0]!).key, fix: { swap: text } }));
    await claimSets(a.siteId, a.scanId, changes);
    const outcome = await a.correct(page, changes, mentions, Math.max(0, ...changes.map((change) => on(change.key)?.cents ?? 0))), corrected = outcome.outcome === "corrected";
    for (const change of changes) await storePages(a.siteId, change.key, [...(before.get(change.key) ?? []).filter((row) => row.url !== page.url), pageRow({ url: page.url, scanId: a.scanId, key: change.key }, outcome, on(change.key))], corrected ? a.opened : null);
    if (!corrected) await hold(a.siteId, page, rival, outcome.outcome);
    return corrected ? "corrected" : "none";
  }
}

/** The competitor's passages a page was written from, each that gave a changed value read again as the words that now do.
 *  One that states another figure the new words leave out stays beside them. */
export function poolToday(pool: unknown, changes: readonly FactChange[]): unknown {
  if (!Array.isArray(pool)) return pool;
  return changes.reduce((claims, change) => {
    const now = numbersIn(change.now), gone = numbersIn(change.old.join(" ")).filter((value) => !now.includes(value)), host = hostOf(change.url);
    const theirs = claims.filter((claim) => typeof claim.url === "string" && hostOf(claim.url) === host), gave = theirs.filter((claim) => numbersIn(String(claim.passage)).some((value) => gone.includes(value)));
    const like = { ...(gave[0] ?? theirs[0]) };
    delete like.sums;
    const stays = (claim: Record<string, unknown>) => !gave.includes(claim) || numbersIn(String(claim.passage)).some((value) => !gone.includes(value) && !now.includes(value));
    return [...claims.filter(stays), { ...like, passage: change.now, url: change.url, readAt: change.readAt }];
  }, pool as Record<string, unknown>[]);
}
