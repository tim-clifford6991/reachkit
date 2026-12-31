// SPEC §7 *A fact the business changed* (3 and 4): a fact the business changed on its own site or
// in Settings is corrected in place on every live page of ours that states it, once per set,
// outside the seven dated days and outside "one page a day"; a claim that breaks a rival rule is
// removed alone in the same step, and a value a competitor changed on its own page follows it there (`./rival.ts`). Every version enters review in this step, so the set takes one
// window from this step's clock, and the Monday mail that follows it is the set's one notice, with
// its one stop (`./stop.ts`).
import { FACT_CHANGE_CALLS, FACT_CHANGE_RECENT_SCANS } from "@/lib/config/constants";
import { siteRulesOf } from "@/lib/generate/pipeline/battery";
import { withCostContext } from "@/lib/costs";
import { DRAFT_POLICY_VERSION } from "@/lib/generate/cost";
import { siteSets } from "@/lib/generate/recheck";
import { failingClaims, storedLivePage } from "@/lib/generate/live-recheck";
import { generateStore } from "@/lib/generate/store";
import type { Locale } from "@/lib/locale/locales";
import { siteLocale } from "@/lib/locale/site";
import { readMeasuredText } from "@/lib/measure/text";
import { waitingFrom } from "@/lib/generate/unlink-gone";
import { opportunityById } from "@/lib/opportunities";
import { holdOf, stoppedRefreshes } from "@/lib/publish/take-down/standing";
import { addDays } from "@/lib/scan/weekly/week";
import { correctPage, type PageOutcome } from "./correct";
import { asEndedOffer, askedChanges, changedPages, hash, lastTwoReads, oneAnOffer, sameOffer, stillOffered, stillStated, unreadEnds, type FactChange } from "./detect";
import { mentionsOn, statesOn, unclearOn, type LiveWords, type Mention, type Whose } from "./match";
import { correctRivalFacts, type LivePage } from "./rival";
import { standingSettings } from "./settings";
import { setAsideUnconfirmed } from "./stop";
import { tellEnding } from "./tell";
import { callsBought, citedFacts, claimSets, datedPrices, endingPrices, lastJudged, LEFT_UNCLEAR, pageRow, priceSets, setPages, setsHeld, spentOn, storeJudged, storePages, type SetPage } from "./store";

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);

/** The rivals a place may name: each recorded name or domain, and a domain's own name. */
function rivalNames(rivals: readonly string[]): string[] {
  return [...new Set(rivals.flatMap((rival) => [rival, ...(/\./.test(rival) && (rival.split(".")[0] ?? "").length >= 4 ? [rival.split(".")[0]!] : [])]))];
}

/** The live version's words, each place a figure may stand. */
function liveWords(title: string | null, body: string, meta: Record<string, unknown>): LiveWords {
  const faq = Array.isArray(meta.faq) ? (meta.faq as { question?: unknown; answer?: unknown }[]).filter((pair) => typeof pair?.question === "string" && typeof pair.answer === "string") : [];
  return { title: title ?? "", heading: text(meta.heading), description: text(meta.description), faq: faq as { question: string; answer: string }[], body };
}

interface Step {
  siteId: string;
  /** The pass whose reads are judged. Absent, the step runs between two passes, on the prices the last one read as ending. */
  pass?: { scanId: string; domain: string };
  now: Date;
  untilMs: number;
}

/** What a pass's reads say the business changed, and what the customer changed in Settings, each stored as a set. */
async function changesOf(a: { siteId: string; scanId: string; domain: string; now: Date; untilMs: number }, locale: Locale) {
  const { language } = locale;
  const reads = (await readMeasuredText({ siteId: a.siteId, customerOnly: true, recent: FACT_CHANGE_RECENT_SCANS })).map((read) => ({ url: read.url, text: read.text, at: read.measuredAt, ...(read.rendered === true ? { rendered: true as const } : {}) }));
  const stands = await lastJudged(a.siteId, a.scanId), last = lastTwoReads(reads, stands), changed = changedPages(last, language, await citedFacts(a.siteId));
  // A price about to end is news of its day, not of the page's words, so its page is never settled.
  const moved = new Set([...last.filter((page) => !page.settled).map((page) => page.after.url), ...changed.filter((page) => page.ends).map((page) => page.after.url)]);
  const settled = new Set(changed.map((page) => page.after.url).filter((url) => !moved.has(url)));
  let bought = await callsBought(a.scanId);
  const mayBuy = () => Date.now() <= a.untilMs && ++bought <= FACT_CHANGE_CALLS;
  const { changes: raised, judged, failed } = await withCostContext({ scanId: a.scanId, cap: "WEEK", policyVersion: DRAFT_POLICY_VERSION, rollUp: "none", activity: "weekly" }, (cost) => askedChanges(cost, { siteId: a.siteId, pages: changed, last: stands, settled, locale, mayBuy }));
  const dated = raised.some((change) => change.kind === "price" && change.until === undefined) ? await datedPrices(a.siteId) : [];
  const found = oneAnOffer(raised, language).filter((change) => !stillOffered(change, reads)).map((change): FactChange => {
    const still = stillStated(change, last.map((read) => read.after), language);
    // The whole site states a price until it ends, which shows no other plan's.
    return still.length === 0 || change.until !== undefined ? change : { ...change, still };
  }).map((change) => asEndedOffer(change, dated, reads, a.now, language));
  if (found.length > 0) await claimSets(a.siteId, a.scanId, found);
  await storeJudged(a.siteId, a.scanId, { last, stands, failed, unjudged: changed.map((page) => page.after.url).filter((url) => !settled.has(url) && !judged.includes(url)) });
  await setAsideUnconfirmed(a.siteId, found, judged);
  const settings = await standingSettings(a.siteId, a.domain), changes = [...found, ...settings];
  for (const change of changes) console.log(JSON.stringify({ event: "fact_change_set", siteId: a.siteId, set: change.key, kind: change.kind, old: change.old, was: change.was, now: change.now, url: change.url }));
  // A page giving the end of a price that no call answered for, or that could not be fetched: nothing can be made ready for that day.
  const unread = [...new Set([...changed.filter((page) => page.ends && !judged.includes(page.after.url)).map((page) => page.after.url), ...unreadEnds(reads, a.now, language)])];
  return { scanId: a.scanId, changes, settings, unread };
}

/** The fact step, of a pass or of a day after it: what changed, and each page that states it corrected or listed. A day's
 *  finds the pages that went live since and state a price about to end. It never throws, so it never fails the pass or
 *  holds back its mail. `left` counts the pages the round's time ran out before. */
export async function correctChangedFacts(step: Step): Promise<{ left: number }> {
  const { siteId, pass } = step;
  try {
    const ending = pass === undefined ? await endingPrices(siteId, step.now) : [];
    if (pass === undefined && ending.length === 0) return { left: 0 };
    const locale = await siteLocale(siteId), { language } = locale;
    const { changes, settings, scanId, unread } = pass === undefined ? { unread: [] as string[], changes: ending as FactChange[], settings: [] as FactChange[], scanId: ending[0]!.scan } : await changesOf({ siteId, now: step.now, untilMs: step.untilMs, ...pass }, locale);
    const a = { ...step, scanId };
    const store = generateStore();
    const [site, report] = await Promise.all([store.siteFacts(a.siteId), store.latestReport(a.siteId)]);
    if (site === null || report === null) return { left: 0 };
    const whose: Whose = { name: siteRulesOf(site, report).businessName, domain: site.domain, rivals: rivalNames(site.rivals) };
    const day = step.now.toISOString().slice(0, 10), eve = ending.filter((change) => day >= addDays(change.until, -1)), unready = new Set<string>();
    // An unclear price that ends is told on its eve, any other in the pass that reads it.
    const tellable = pass === undefined ? eve : changes.filter((change) => change.until === undefined || change.offer !== undefined);
    let unclear: { change: FactChange; page: SetPage }[] = [];
    const [stopped, linking, stored, prices, dated] = await Promise.all([stoppedRefreshes(a.siteId), waitingFrom(a.siteId), setPages(a.siteId, changes.map((change) => change.key)), tellable.length === 0 ? [] : priceSets(a.siteId), changes.some((change) => change.until !== undefined) ? datedPrices(a.siteId) : []]);
    // One reading gives an offer's prices together and another apart, so each change answers to every stored set of its offer.
    const sameEnd = new Map(changes.map((change) => [change.key, dated.filter((one) => one.until === change.until && sameOffer(one, change, language)).map((one) => one.key)]));
    let world: Awaited<ReturnType<typeof siteSets>> | undefined;
    const pages = new Map(changes.map((change) => [change.key, new Map((stored.get(change.key) ?? []).map((page) => [page.url, page]))]));
    // The window opens at this step's own clock, never the pass's earlier one, so it runs from the mail's moment.
    const opened = new Date(Math.max(a.now.getTime(), Date.now()));
    let left = 0;
    const theirs: LivePage[] = [];
    // One page that cannot be corrected leaves the rest to be.
    const correctedAt = async ({ url, live, words }: Pick<LivePage, "url" | "live" | "words">, sets: readonly FactChange[], mentions: readonly Mention[], priorCents: number, windowless: boolean): Promise<PageOutcome> => {
      try {
        const opportunity = await opportunityById(live.draft.opportunity_id);
        if (opportunity === null) return { draftId: null, outcome: "left:no_topic", cents: 0 };
        world ??= await siteSets(a.siteId, site, report);
        return await correctPage({ siteId: a.siteId, scanId: a.scanId, url, live, words, mentions, changes: sets, world: { ...world, opportunity, now: a.now }, language, locale, now: opened, priorCents, whose, windowless });
      } catch (error) {
        console.warn(JSON.stringify({ event: "fact_not_corrected", siteId: a.siteId, url, why: error instanceof Error ? error.message : "error" }));
        return { draftId: null, outcome: "left:error", cents: 0 };
      }
    };
    for (const url of [...new Set((await store.livePages(a.siteId)).map((page) => page.url))]) {
      if (Date.now() > a.untilMs) {
        left++;
        if (eve.length > 0) unready.add(url);
        continue;
      }
      const live = await store.liveVersionAt(a.siteId, url);
      if (live === null || (live.draft.body_md ?? "") === "") continue;
      const meta = (typeof live.draft.meta === "object" && live.draft.meta !== null ? live.draft.meta : {}) as Record<string, unknown>;
      const words = liveWords(live.draft.title, live.draft.body_md ?? "", meta);
      const why = holdOf({ meta, transitions: live.draft.transitions, url }, stopped);
      if (pass !== undefined && why === null) theirs.push({ url, live, meta, words });
      const page = why !== null ? null : storedLivePage({ draftId: live.draft.id, liveUrl: url, markdown: words.body, meta, competitors: site.rivals });
      const claims = page === null ? [] : failingClaims(page);
      if (claims === null) console.warn(JSON.stringify({ event: "fact_not_corrected", siteId: a.siteId, url, why: "rival_not_found" }));
      const unsaid = why !== null ? [] : unclearOn(words, tellable, whose, language).filter((change) => !prices.some((one) => one.pages.some((each) => each.url === url && each.outcome === LEFT_UNCLEAR) && sameOffer(one, change, language)));
      if ((claims ?? []).length === 0 && unsaid.length === 0 && mentionsOn(words, changes, whose, language).length === 0) continue;
      const held = await setsHeld(a.siteId, live.draft.opportunity_id);
      const stoppedOffer = (change: FactChange) => sameEnd.get(change.key)!.some((key) => held.stopped.has(key));
      // A version made for one page of the site replaces the price another page gives too, so only an old price it leaves is told.
      const replaced = (change: FactChange, by: ReadonlySet<string>) => {
        const gone = prices.filter((one) => by.has(one.key) && one.unit === change.unit).flatMap((one) => one.old), rest = change.old.filter((value) => !gone.includes(value));
        return rest.length < change.old.length && !statesOn(words, change, rest, whose, language);
      };
      const owed = why === null && mentionsOn(words, eve.filter((change) => !held.keys.has(change.key) && !stoppedOffer(change) && !replaced(change, held.waiting)), whose, language).length > 0;
      if (owed) unready.add(url);
      // An offer's end the page was already corrected for keeps only what stays true.
      const correctedFor = (meta.correction as { sets?: unknown } | undefined)?.sets;
      const answered = (change: FactChange) => held.keys.has(change.key) || stoppedOffer(change) || (change.offer !== undefined && Array.isArray(correctedFor) && sameEnd.get(change.key)!.some((key) => correctedFor.includes(key)));
      for (const change of unsaid) if (!answered(change) && !replaced(change, held.waiting)) unclear.push({ change, page: { cents: 0, tries: 0, ...pages.get(change.key)!.get(url), url, draftId: null, outcome: LEFT_UNCLEAR, scan: a.scanId } });
      if (held.open) continue;
      const corrected = (sets: readonly FactChange[], mentions: readonly Mention[], priorCents: number, windowless: boolean) => correctedAt({ url, live, words }, sets, mentions, priorCents, windowless);
      const row = (outcome: PageOutcome & { live?: string }, before: SetPage | undefined, key: string): SetPage => pageRow({ url, scanId: a.scanId, key }, outcome, before);
      const tried = (change: FactChange) => pages.get(change.key)?.get(url);
      // A day's step takes the next try, so a price's page is ready before it ends.
      const spent = (page: SetPage | undefined) => spentOn(page, pass === undefined ? undefined : a.scanId);
      // A false claim about a named company goes first, at 0¢ and with no window; the page's changed facts follow next pass.
      if (claims !== null && claims.length > 0) {
        const old = claims.map((claim) => claim.text.trim()), key = hash([a.siteId, url, "rival", live.draft.id]);
        const set: FactChange = { key, kind: "rival", unit: "", old, was: old.join(" "), now: "", url, readAt: opened.toISOString() };
        const before = (await setPages(a.siteId, [key])).get(key)?.[0];
        if (!held.keys.has(key) && !spent(before)) {
          await claimSets(a.siteId, a.scanId, [set]);
          const done = row(await corrected([set], claims.map((claim) => ({ ...claim, set: key, fix: { swap: "" } })), 0, true), before, key);
          await storePages(a.siteId, key, [done], done.outcome === "corrected" ? opened : null);
          if (done.outcome === "corrected") continue;
        }
      }
      // An offer's end the customer stopped is stopped here too, and listed once whatever pages gave it.
      for (const change of changes) if (stoppedOffer(change) && !changes.some((each) => sameEnd.get(each.key)!.some((key) => sameEnd.get(change.key)!.includes(key)) && tried(each) !== undefined) && mentionsOn(words, [change], whose, language).length > 0) pages.get(change.key)!.set(url, row({ draftId: null, outcome: "left:stopped", cents: 0, live: live.draft.id }, undefined, change.key));
      const due = changes.filter((change) => !answered(change) && !spent(tried(change)));
      const mentions = mentionsOn(words, due, whose, language);
      const named = due.filter((change) => mentions.some((mention) => mention.set === change.key));
      // One version goes live at one moment: what is wrong today first, a price about to end by a later day's step.
      const waits = (change: FactChange) => (change.offer === undefined ? change.until : undefined);
      const until = named.some((change) => waits(change) === undefined) ? undefined : named.map((change) => waits(change)!).sort()[0];
      const touched = named.filter((change) => waits(change) === until);
      if (touched.length === 0) continue;
      // A version with a new link goes live first, and the price's is made from it a day later; on the last day the price goes first.
      if (until !== undefined && linking.has(live.draft.id) && day < addDays(until, -1)) continue;
      const record = (outcome: PageOutcome & { live?: string }) => touched.forEach((change) => pages.get(change.key)!.set(url, row(outcome, tried(change), change.key)));
      // A page the customer edited, stopped or took down is theirs: listed, never corrected.
      if (why !== null) {
        record({ draftId: null, outcome: `left:${why}`, cents: 0, live: live.draft.id });
        continue;
      }
      const done = await corrected(touched, mentionsOn(words, touched, whose, language), Math.max(0, ...touched.map((change) => tried(change)?.cents ?? 0)), false);
      record(done);
      if (done.outcome === "corrected" || done.outcome === "left:unchanged") unready.delete(url);
      if (done.outcome === "corrected") unclear = unclear.filter((one) => one.page.url !== url || !replaced(one.change, new Set(touched.map((change) => change.key))));
    }
    const named = new Set(unclear.map(({ page }) => page.url)), told = new Map<string, { sentence: string; at: string; was: string[]; urls: string[] }>();
    for (const { change, page } of unclear) {
      const key = `${change.url}|${change.now}`, one = told.get(key);
      told.set(key, { sentence: change.now, at: change.url, was: [...new Set([...(one?.was ?? []), change.was])], urls: [...new Set([...(one?.urls ?? []), page.url])] });
    }
    const sentences = named.size === 0 ? {} : { unclear: [...told.values()] };
    const mailed = pass === undefined
      ? unready.size + named.size > 0 && (await tellEnding({ siteId, domain: site.domain, cause: "not-ready", day: eve.map((change) => change.until!).sort()[0]!, urls: [...unready].filter((url) => !named.has(url)), ...sentences }, step.now))
      : left === 0 && named.size > 0 && (await tellEnding({ siteId, domain: site.domain, cause: "unclear", day, urls: [], ...sentences }, step.now));
    // Kept only once told, so a mail that did not leave is tried again.
    if (mailed) for (const { change, page } of unclear) pages.get(change.key)!.set(page.url, page);
    for (const change of changes) {
      const kept: SetPage[] = [...pages.get(change.key)!.values()];
      await storePages(a.siteId, change.key, kept, kept.some((page) => page.outcome === "corrected") ? opened : null, settings.includes(change) && (stored.get(change.key) ?? []).length === 0 ? a.scanId : undefined);
    }
    if (left === 0 && unread.length > 0) await tellEnding({ siteId, domain: site.domain, cause: "unread", day, urls: unread }, step.now);
    // The business's own facts go first; a page they made a version of is left to it.
    const waits = left > 0 || pass === undefined ? 0 : await correctRivalFacts({ siteId, scanId, pages: theirs, waiting: linking, rivals: site.rivals, whose, locale, untilMs: a.untilMs, bought: await callsBought(scanId), opened, correct: (page, sets, mentions, priorCents) => correctedAt(page, sets, mentions, priorCents, false) });
    return { left: left + waits };
  } catch (error) {
    console.warn(JSON.stringify({ event: "fact_change_failed", siteId, error: error instanceof Error ? error.message : String(error) }));
    return { left: 0 };
  }
}
