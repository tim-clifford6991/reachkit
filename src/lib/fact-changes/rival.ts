// SPEC §7 *A fact the business changed*: a competitor's own page, read again once a pass, against the live pages that link it.
// Code picks the lines that speak of that competitor, one call names each value its page now gives otherwise, and code
// keeps an answer only where that page states it word for word. One value refused, or the old one left standing anywhere
// it may be that competitor's, and the page stays as it is and the owner is told: nothing half-corrected goes live.
import { z } from "zod";
import { FACT_CHANGE_CALL, FACT_CHANGE_CALLS, INFERENCE_TIMEOUT_MS, RIVAL_CHANGE } from "@/lib/config/constants";
import { withCostContext, type CostContext } from "@/lib/costs";
import { DRAFT_POLICY_VERSION } from "@/lib/generate/cost";
import { waitingVersion } from "@/lib/generate/edit-live";
import { urlKey } from "@/lib/generate/links/select";
import { MONTH_RE, NOT_NOW_AFTER_RE, NOT_NOW_BEFORE_RE, YEAR_RE } from "@/lib/generate/price";
import { fetchPage, RESEARCH_READ_SOURCE, type ReadPage } from "@/lib/generate/pipeline/read-page";
import { checkGrounding } from "@/lib/generate/rules/grounding";
import { namedRivals, rivalsNamedIn, type NamedRival } from "@/lib/generate/rules/rivals";
import { linksOf, renderOf } from "@/lib/generate/rules/text";
import type { DraftRow } from "@/lib/generate/store";
import { hostOf } from "@/lib/host";
import type { Language, Locale } from "@/lib/locale/locales";
import { figuresIn } from "@/lib/market/prompts/misstated";
import { namesSite } from "@/lib/measure/drivers";
import { googleRead, readingOf } from "@/lib/measure/page-reading";
import { opsEventRead, replaceOpsEvent } from "@/lib/ops/events";
import { escapeRegExp } from "@/lib/regexp";
import type { PageOutcome } from "./correct";
import { hash, type FactChange } from "./detect";
import { paidPrices, type LiveWords, type Mention, type Place, type Whose } from "./match";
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

/** One line of a live page, and whether it speaks of the competitor (`theirs`) or of another company (`others`). `foreign`: its
 *  parts that are only another company's: a table cell in that company's column, or the whole line where it names no one else. */
interface Line {
  place: Place;
  text: string;
  theirs: boolean;
  others: boolean;
  foreign: string[];
}

const NUMBER_RE = /\d+(?:[.,]\d+)*/g;
const numbersIn = (text: string): string[] => text.match(NUMBER_RE) ?? [];
const plain = (text: string): string => text.replace(/\*\*/g, "").replace(/\s+/g, " ").trim().toLowerCase();
const SIGNS: Readonly<Record<string, string>> = { usd: "$", eur: "€", gbp: "£" };
const currencyOf = (text: string): string => (text.match(/[£$€]|usd|eur|gbp/gi) ?? []).map((mark) => SIGNS[mark.toLowerCase()] ?? mark).join("");
/** A figure however it is written: "1,200" and "1200", "29" and "29.00". */
const amountOf = (figure: string): string => figure.replace(/[.,](?=\d{3}(?!\d))/g, "").replace(/[.,]00?$/, "").replace(",", ".");

/** A live page's lines: each speaks of whom it names, or whom the heading over it names. */
export function linesOf(words: LiveWords, names: { theirs: (text: string) => boolean; others: (text: string) => boolean }): Line[] {
  const said = (text: string) => ({ theirs: names.theirs(renderOf(text)), others: names.others(renderOf(text)) });
  let under = { theirs: false, others: false };
  let columns: { theirs: boolean; others: boolean }[] | null = null;
  const line = (place: Place, text: string): Line => {
    const own = said(text), heads = columns ?? [], cells = place === "body" && text.startsWith("|") ? text.split("|") : null;
    const anothers = own.others && !own.theirs ? [text] : (cells ?? []).filter((_cell, at) => heads[at]?.others === true && !heads[at]?.theirs);
    columns = cells === null ? null : (columns ?? cells.map(said));
    if (/^#/.test(text)) under = own;
    return { place, text, theirs: own.theirs || under.theirs, others: own.others || (under.others && !own.theirs), foreign: anothers };
  };
  const body = words.body.split("\n").map((text) => text.trim()).filter((text) => text !== "" && !text.startsWith(":::") && !/^\|[\s|:-]+$/.test(text)).map((text) => line("body", text));
  under = { theirs: false, others: false };
  const faq = words.faq.flatMap(({ question, answer }) => [line("question", question), line("answer", answer)]);
  return [...body, ...faq, ...(["title", "heading", "description"] as const).flatMap((place) => (words[place] ? [line(place, words[place])] : []))];
}

/** What each price of these figures between two places of a text is paid in and per: "£ month", "£ " where nothing says, "£ ?"
 *  where it may be either of two or is no price charged now. */
function paidAs(text: string, figures: readonly string[], language: Language, from = 0, to = text.length): string[] {
  const all = figuresIn(text, language, true).filter((figure) => figure.kind === "price");
  return [...new Set(all.map((figure) => figure.key))].flatMap((unit) => paidPrices(text, unit, language)).filter((price) => price.at >= from && price.at < to && numbersIn(price.raw).some((value) => figures.includes(value))).map((price) => {
    const end = price.at + price.raw.length, rest = text.slice(end, all.find((figure) => figure.at > price.at)?.at).split(/[.!?;|]\s/)[0]!;
    if (NOT_NOW_BEFORE_RE.test(text.slice(0, price.at).replace(/\p{Sc}\s?$/u, "")) || NOT_NOW_AFTER_RE.test(text.slice(end))) return `${price.key} ?`;
    // "for the year" names its period in words of its own.
    const word = ["", "?"].includes(price.per) ? rest.match(/\p{L}+/gu)?.find((each) => MONTH_RE.test(each) || YEAR_RE.test(each)) : undefined;
    return `${price.key} ${word === undefined ? price.per : MONTH_RE.test(word) ? "month" : "year"}`;
  });
}

/** A quote among the words that stand around it, which may give the period it leaves out. */
function around(quote: string, theirs: string): { text: string; from: number; to: number } {
  const text = theirs.replace(/\*\*/g, "").replace(/\s+/g, " "), from = text.toLowerCase().indexOf(plain(quote)), to = from + plain(quote).length;
  const before = /(?:\S+\s+){0,6}\S*$/.exec(text.slice(0, from))![0], after = /^\S*(?:\s+\S+){0,6}/.exec(text.slice(to))![0];
  return { text: text.slice(from - before.length, to + after.length), from: before.length, to: before.length + to - from };
}

/** Why code refuses a named change, or `null` for one it makes. */
function refused(one: Finding, line: string, theirs: string, language: Language): string | null {
  if (one.verdict === "over") return "over";
  if (one.old === "" || !line.includes(one.old)) return "old not in the line";
  if (one.new === "" || one.old === one.new) return "no new value";
  if (one.quote === "" || !plain(theirs).includes(plain(one.quote))) return "quote not theirs";
  if (currencyOf(one.old) !== currencyOf(one.new)) return "another currency";
  const said = numbersIn(one.quote), next = numbersIn(one.new);
  if (next.length === 0) return "no figure";
  if (next.some((value) => !said.includes(value))) return "figure not in the quote";
  if (numbersIn(one.old).every((value) => said.includes(value))) return "old still stands";
  if (inOurWords(one.old, one.new) === null) return "other words";
  // A price is one on both sides, in one currency and paid per the same, or it is not touched.
  const now = around(one.quote, theirs), ours = paidAs(renderOf(line), numbersIn(one.old), language), its = paidAs(now.text, next, language, now.from, now.to);
  if (currencyOf(one.old) === "") return ours.length + its.length > 0 ? "a price without its currency" : null;
  return ours.length === 0 || its.length === 0 || new Set([...ours, ...its]).size > 1 || ours[0]!.endsWith("?") ? "another currency or period" : null;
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

/** What one answer makes of a page: each value to change and each line as it then stands, or why the page is left. A value
 *  is changed only in a line the answer named, where it stands once and in no other company's part. `sums` are amounts worked out from an old value. */
export function judged(lines: readonly Line[], found: readonly Finding[], theirs: string, language: Language, sums: readonly string[] = []): { held: string } | { changes: Change[]; lines: { line: Line; text: string }[] } {
  const claims = lines.filter((line) => line.theirs), values = new Map<string, Change & { at: Set<number> }>();
  for (const one of found) {
    const line = claims[one.i]?.text ?? "", why = refused(one, line, theirs, language), now = inOurWords(one.old, one.new), held = values.get(one.old);
    if (why !== null || now === null) return { held: why ?? "other words" };
    if (held !== undefined && held.now !== now) return { held: "two new values" };
    values.set(one.old, held ?? { old: one.old, now, quote: one.quote, was: line, at: new Set() });
    values.get(one.old)!.at.add(one.i);
  }
  if (values.size === 0) return { changes: [], lines: [] };
  const all = [...values.values()].sort((x, y) => y.old.length - x.old.length);
  // Swapped in one go, so a price that became another plan's old one is not changed twice.
  const swapped = claims.map((line, i) => {
    const mine = all.filter((value) => value.at.has(i));
    return mine.length === 0 ? line.text : line.text.replace(new RegExp(mine.map((value) => whole(value.old)).join("|"), "gu"), (old) => values.get(old)!.now);
  });
  const stated = (texts: readonly string[]) => new Set(texts.flatMap((text) => figuresIn(text, language, true).flatMap((figure) => figure.values.map((value) => `${figure.kind}|${figure.key}|${value}`))));
  const next = stated(all.map((value) => value.now)), was = stated(all.map((value) => value.old));
  const stands = (text: string, but: ReadonlySet<string>) => all.some((value) => !but.has(value.old) && timesIn(text, value.old) > 0) || [...stated([text])].some((figure) => was.has(figure) && !but.has(figure));
  const news = new Set([...next, ...all.map((value) => value.now)]);
  for (const [i, line] of claims.entries()) {
    if (all.some((value) => value.at.has(i) && (timesIn(line.text, value.old) !== 1 || line.foreign.some((part) => timesIn(part, value.old) > 0)))) return { held: "unclear whose value" };
    // A new value that is also another's old one may stand only in a line that was changed.
    if (stands(swapped[i]!, swapped[i] === line.text ? new Set() : news)) return { held: "old value left" };
    // The correction finds a line by its words, so one that stands inside another is not told apart.
    if (swapped[i] !== line.text && lines.some((each) => (each.text !== line.text || !each.theirs) && each.text.includes(line.text))) return { held: "unclear which line" };
  }
  if (lines.some((line) => !line.theirs && !line.others && stands(line.text, new Set()))) return { held: "old value elsewhere" };
  if (lines.some((line) => sums.some((sum) => timesIn(line.text, sum) > 0))) return { held: "a sum of the old value" };
  return { changes: all.map(({ old, now, quote, was: line }) => ({ old, now, quote, was: line })), lines: claims.flatMap((line, i) => (swapped[i] === line.text ? [] : [{ line, text: swapped[i]! }])) };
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
  locale: Locale;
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
        const done = await one(cost, purse, page, rival, stored, rivals, held.stopped).catch((error: unknown) => {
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
  async function one(cost: CostContext, purse: CostContext, page: LivePage, rival: NamedRival, stored: readonly Stored[], rivals: readonly NamedRival[], stopped: ReadonlySet<string>): Promise<"corrected" | "none" | "late"> {
    const reads = (await Promise.all([...new Map(stored.map((claim) => [urlKey(claim.url), claim.url])).values()].map(async (url) => ({ url, page: await readNow(cost, url) })))).flatMap((read) => (read.page === null ? [] : [{ url: read.url, page: read.page }]));
    const readOf = (claim: Stored) => reads.find((read) => urlKey(read.url) === urlKey(claim.url))?.page;
    const moved = stored.filter((claim) => { const now = readOf(claim); return now !== undefined && checkGrounding({ grounded: { passage: claim.passage, url: claim.url, readAt: new Date(now.readAt) }, sourceText: wordsOf(now) }) !== null; });
    if (moved.length === 0) return "none";
    const others = rivals.filter((other) => other.domain !== rival.domain);
    const lines = linesOf(page.words, { theirs: (text) => rivalsNamedIn(text, [rival]).length > 0, others: (text) => namesSite(text, a.whose.name, a.whose.domain) || rivalsNamedIn(text, others).length > 0 });
    const input = { task: JUDGE, competitor: rival.name ?? rival.domain, theirs: reads.map((read) => wordsOf(read.page).slice(0, Math.floor(RIVAL_CHANGE.chars / reads.length))).join("\n"), claims: lines.filter((line) => line.theirs).map((line, i) => ({ i, text: line.text })) };
    if (input.claims.length === 0 || JSON.stringify(input).length > FACT_CHANGE_CALL.longest) return "none";
    if (Date.now() + INFERENCE_TIMEOUT_MS.sonnet > a.untilMs) return "late";
    const { llm } = await import("@/lib/llm");
    const answer = await llm(purse, { site: "generate.fact_change", tier: "sonnet", schema: VERDICTS, locale: a.locale, input });
    if (answer.kind === "unmeasured" || answer.value.found.length === 0) return "none";
    const verdict = judged(lines, answer.value.found, input.theirs, a.locale.language, moved.flatMap((claim) => claim.sums ?? []));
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
