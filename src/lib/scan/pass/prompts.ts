// src/lib/scan/pass/prompts.ts — asking the AI engines the market's prompts, the tracked prompts and the page questions.
import { EVIDENCE_BOUNDS, PAGE_QUESTION_RETIRE_WEEKS, PROMPT_ENGINES, TRACKED_PROMPTS } from "@/lib/config/constants";
import { hostOf, ownOf } from "@/lib/host";
import type { MarketConclusion } from "@/lib/market/infer/types";
import { spokenMarket } from "@/lib/market/infer/terms";
import { buyerPrompts } from "@/lib/market/questions/buyer-prompts";
import { askedWords, readPromptAnswer } from "@/lib/market/prompts/answer";
import { panelOf, type SameQuestion } from "@/lib/market/prompts/generate";
import { promptSiteName } from "@/lib/market/prompts/names";
import { nextPromptSet, type TrackedPrompt } from "@/lib/market/prompts/set";
import { widerQuestions } from "@/lib/market/prompts/wider";
import { placedByConsole, slotDepth, trackedQuestions } from "@/lib/market/questions/tracked";
import { askedIn } from "@/lib/locale/place";
import { classifyReferences } from "@/lib/measure";
import { unmeasured } from "@/lib/measure/measured";
import { CONSOLE_READ } from "@/lib/measure/page-reading";
import { aiMode, llmScraper, serpOrganic } from "@/lib/vendors/dataforseo";
import type { SerpResult } from "@/lib/vendors/dataforseo/types";
import { pageQuestionCandidates, pageQuestionHistory } from "../page-questions";
import type { MarketPromptAnswer, PromptAnswer, PromptEngine } from "../report";
import { attempt, cacheScope, failed, localeOfPass, noBattery, queueOf, serpAbortFor, serpWindowOf, type StageArgs, untilCeiling } from "./sections";
import { askTheBattery, newEngineWatch } from "./battery";

/** The market's buyer prompts, asked of AI Mode beside the twelve inside their budget, clock, cap and deadline. Built from the market this pass concluded,
 *  so a pass that moved to a new market reads who answers in it before its rivals are concluded. Never in the score; an unanswered prompt is left out; never throws. */
export async function askTheMarketPrompts(a: StageArgs): Promise<void> {
  const { bounds, cost, parameters, sections } = a;
  if (!parameters.battery || parameters.marketPrompts === 0 || sections.market === null) return;
  // Asked in the words buyers search, for the buyer the founder named.
  const prompts = buyerPrompts(spokenMarket(sections.market, sections.founderBuyer), parameters.marketPrompts, localeOfPass(a).language, localeOfPass(a).place);
  await Promise.all(
    prompts.map(async (prompt) => {
      if (bounds.stopNow() !== null) return;
      const got = await attempt("asking_the_twelve", () =>
        aiMode(cost, {
          query: prompt,
          locale: localeOfPass(a),
          mode: parameters.serpMode,
          scope: cacheScope(a),
          untilMs: untilCeiling(bounds, parameters),
          abortMs: serpAbortFor(bounds, parameters),
        })
      );
      if (sections.sealed || failed(got) || got.kind === "unmeasured" || !got.value.answered) return;
      const cited = got.value.citedDomains.map(hostOf);
      const text = got.value.text;
      // The score's own reading of linked and named.
      const reading = classifyReferences(got.value.citedDomains, ownOf({ domain: a.domain, answersAt: sections.measurement?.answersAt }), { urls: got.value.citedUrls ?? [], text, siteName: sections.siteName, town: localeOfPass(a).place?.name });
      sections.marketPrompts.push({
        prompt,
        citedDomains: cited,
        namesSite: reading.cited || reading.mentioned,
        excerpt: text.slice(0, EVIDENCE_BOUNDS.excerptChars),
      });
    })
  );
  console.log(
    JSON.stringify({ event: "market_prompts", asked: prompts.length, answered: sections.marketPrompts.length })
  );
}

/** The site's AI panel, asked by the weekly pass and a founder's re-measure beside the twelve, inside the same clock, `WEEK` cap and deadline.
 *  The set is `sites.tracked_prompts`: drawn from the twelve once, then rotated only as `nextPromptSet` allows. Each item is asked
 *  of AI Mode as searched and of ChatGPT as its closest "People also ask" question on the current report, `TRACKED_PROMPTS.RUNS` times, each run with its own cache key.
 *  Each answer's reading is stored, never the prose; an unanswered ask leaves the denominator. Its answers join the rival evidence. Never throws. */
export async function askTheTrackedPrompts(a: StageArgs): Promise<void> {
  const { bounds, cost, parameters, sections, siteId } = a;
  const asks = parameters.trackedPrompts || (a.asksTrackedPrompts === true && parameters.battery);
  if (!asks || siteId === undefined || bounds.stopNow() !== null) return;
  // Each day's asks are their own samples: without the day in the key, a Monday pass two days after a re-measure would be served its answers.
  // A retry the same day is served what it already bought.
  const asOf = a.startedAt.toISOString().slice(0, 10);
  try {
    const [{ readPromptSet, writePromptSet }, { readSiteMarket }, { readSiteProfile }] = await Promise.all([
      import("@/lib/market/prompts/store"),
      import("@/lib/market/infer/stored"),
      import("@/lib/site-profile/store"),
    ]);
    const site = await readSiteMarket(siteId).catch((error: unknown) => {
      if (sections.market === null) throw error;
      return null;
    });
    const market = sections.market ?? site?.stored.current ?? null;
    if (market === null) {
      console.log(JSON.stringify({ event: "tracked_prompts", asked: 0, because: "no_market" }));
      return;
    }
    const profile = await readSiteProfile(a.domain);
    const siteName = promptSiteName(profile?.siteName ?? null, a.domain);
    const pages = await import("@/lib/known-content/ours").then(({ readServedPages }) => readServedPages(siteId, profile?.inventory));
    const stored = await readPromptSet(siteId);
    // The twelve as this pass asks them.
    const twelve = sections.questions.kind === "unmeasured" ? sections.selected : sections.questions.value.map((question) => question.search);
    const searches = twelve.map((search) => search.keyword);
    const { language, place } = localeOfPass(a);
    const [{ questions, topics, same }, knowledge] = await Promise.all([
      storedSearches(siteId, market),
      import("@/lib/site-profile/knowledge/read").then(({ readKnowledgeBase }) => readKnowledgeBase({ siteId, domain: a.domain })),
    ]);
    const where = place === undefined ? {} : { place };
    const wider = widerQuestions({
      sources: {
        founder: knowledge?.questions.find((item) => item.source.kind === "founder")?.text ?? null,
        topics,
        asked: questions,
        problems: (knowledge?.problems ?? []).map((item) => item.text),
      },
      market: spokenMarket(market),
      held: stored.prompts.filter((prompt) => prompt.wider),
      language,
      ...where,
    });
    const panel = searches.length === 0 ? [] : panelOf({ searches, questions, wider, known: [a.domain, ...(site?.competitors ?? [])], same, siteName, rivals: market.rivals, language, ...where });
    const set = nextPromptSet(stored, panel, new Date(), same);
    if (set.prompts.length === 0 || sections.sealed) return;
    if (set !== stored) await writePromptSet(siteId, set);
    if (set.rebuiltAt !== undefined && set.rebuiltAt !== stored.rebuiltAt) {
      console.log(JSON.stringify({ event: "tracked_prompts_rebuilt", siteId, from: stored.prompts.length, to: set.prompts.length }));
    }

    const answers: PromptAnswer[] = [];
    const evidence = new Map<string, MarketPromptAnswer>();
    let asked = 0;
    const askOne = async (prompt: TrackedPrompt, engine: PromptEngine, run: number): Promise<void> => {
      if (bounds.stopNow() !== null) return;
      asked += 1;
      const scope = cacheScope(a);
      const untilMs = untilCeiling(bounds, parameters);
      const locale = localeOfPass(a);
      const got = await attempt("asking_the_twelve", () =>
        engine === "chatgpt"
          ? llmScraper(cost, { query: askedWords(prompt, engine), mode: "std", scope, locale, untilMs, run, asOf })
          : // The standard queue on every tier: the same ask whichever pass makes it, at one price.
            aiMode(cost, { query: askedWords(prompt, engine), mode: "std", scope, locale, untilMs, run, asOf, abortMs: serpAbortFor(bounds, parameters) })
      );
      if (failed(got) || got.kind === "unmeasured" || !got.value.answered) return;
      const reading = readPromptAnswer({
        text: got.value.text,
        citedDomains: got.value.citedDomains,
        citedUrls: got.value.citedUrls ?? [],
        ownDomain: ownOf({ domain: a.domain, answersAt: sections.measurement?.answersAt }),
        siteName,
        rivals: market.rivals,
        language: locale.language,
        town: locale.place?.name,
        pages,
      });
      answers.push({
        promptId: prompt.id,
        engine,
        run,
        named: reading.named,
        linked: reading.linked,
        ownUrls: reading.ownUrls,
        rivals: reading.rivals,
        ...(reading.alternatives.length === 0 ? {} : { alternatives: reading.alternatives }),
        ...(reading.cited.length === 0 ? {} : { cited: reading.cited }),
        ...(reading.states.length === 0 ? {} : { states: reading.states }),
        ...(reading.possiblyOther ? { possiblyOther: true as const } : {}),
      });
      // A wider question's answer cites guides and publishers, which are no evidence of who does the business's own job.
      if (prompt.kind !== "branded" && prompt.kind !== "comparison" && !prompt.wider && !evidence.has(prompt.id)) {
        evidence.set(prompt.id, {
          prompt: prompt.text,
          citedDomains: got.value.citedDomains.map(hostOf),
          namesSite: reading.named || reading.linked,
          excerpt: got.value.text.slice(0, EVIDENCE_BOUNDS.excerptChars),
        });
      }
    };
    const asks: Promise<void>[] = [];
    for (const prompt of set.prompts) {
      for (const engine of PROMPT_ENGINES) {
        for (let run = 1; run <= TRACKED_PROMPTS.RUNS; run += 1) asks.push(askOne(prompt, engine, run));
      }
    }
    await Promise.all(asks);

    console.log(
      JSON.stringify({ event: "tracked_prompts", prompts: set.prompts.length, asked, answered: answers.length })
    );
    if (sections.sealed) return;
    sections.prompts = {
      siteName,
      asked: set.prompts.map((prompt) => ({ id: prompt.id, kind: prompt.kind, text: prompt.text, ...(prompt.question === undefined ? {} : { question: prompt.question }), ...(prompt.wider ? { wider: true as const } : {}) })),
      asks: set.prompts.length * PROMPT_ENGINES.length * TRACKED_PROMPTS.RUNS,
      ...(set.rebuiltAt === undefined ? {} : { restartedAt: set.rebuiltAt }),
      answers,
    };
    for (const answer of evidence.values()) sections.marketPrompts.push(answer);
  } catch (error) {
    console.log(
      JSON.stringify({
        event: "tracked_prompts_failed",
        because: error instanceof Error ? error.message : String(error),
      })
    );
  }
}

/** What the site's stored passes say of its searches, never bought: the "People also ask" questions on the current
 *  report's SERPs, the searches of the topics with no live page yet that fit the business, best fit first, and whether two searches ask one question, by the join that keeps one page per question (`sameSearch`), whose stored
 *  topics hold the searches already judged the same. A read that fails leaves the market's own words to tell. */
async function storedSearches(siteId: string, market: MarketConclusion): Promise<{ questions: string[]; topics: string[]; same: SameQuestion }> {
  const [{ opportunityStore }, { readOpportunity }, { askedOfReport }, { brandTokensOf, sameSearch, topTensOf }] = await Promise.all([
    import("@/lib/opportunities/store"),
    import("@/lib/opportunities/row"),
    import("@/lib/opportunities/derive/topics"),
    import("@/lib/opportunities/cluster"),
  ]);
  const store = opportunityStore();
  const [report, rows] = await Promise.all([
    store.currentReport(siteId).catch(() => null),
    store.clusterable(siteId).then((stored) => stored.map(readOpportunity)).catch(() => []),
  ]);
  const older = await store.topTens([...new Set(rows.map((row) => row.scanId))]).catch(() => new Map<string, readonly string[]>());
  const topTens = new Map([...older, ...(report === null ? [] : topTensOf(report))]);
  return {
    questions: report === null ? [] : askedOfReport(report).flatMap((serp) => serp.peopleAlsoAsk),
    topics: rows
      .filter((row) => row.status !== "done" && (row.businessFit ?? 0) >= 2)
      .sort((x, y) => (y.businessFit ?? 0) - (x.businessFit ?? 0))
      .flatMap((row) => row.targetQuery ?? []),
    same: sameSearch({ topTens, market, brandTokens: report === null ? [] : brandTokensOf(report) }, rows),
  };
}

/** The published pages' own questions, asked after the twelve inside their budget, each with the battery's two engines and one SERP (its AI Overview free),
 *  which a page Search Console already places is not charged for.
 *  Which questions is decided elsewhere and purely (`trackedQuestions`, `page-questions.ts`). It is the first thing a short pass loses: every worker
 *  re-reads cap and clock before a question, so a ceiling stops the pages and never the market. It writes its own three arrays, which no score reads.
 *  Per question at most 0.96¢ at standard prices; only the first twelve slots read deep, so the most is 11.52¢ + 5.04¢ against `CAPS.WEEK_C`,
 *  however many pages the customer has published. */
export async function askThePageQuestions(a: StageArgs, abandoned: () => boolean): Promise<void> {
  const { bounds, parameters, sections, siteId } = a;
  if (!parameters.pageQuestions || siteId === undefined) return;
  if (abandoned() || bounds.stopNow() !== null) return;

  const at = sections.questions.at;
  const selected = sections.questions.kind === "unmeasured" ? 0 : sections.questions.value.length;
  const [candidates, { misses, lastAsked }, held, market] = await Promise.all([
    pageQuestionCandidates({ siteId, ownRankedRows: sections.measurement?.ownRankedRows ?? [] }),
    pageQuestionHistory(siteId),
    // The stored searches are asked whatever this week selected, so a thin week gives the pages no more than the set's room.
    import("@/lib/market/prompts/store").then(({ readPromptSet }) => readPromptSet(siteId)).then((set) => Math.min(set.prompts.length, TRACKED_PROMPTS.PANEL), () => 0),
    // The rivals the tracked prompts read answers for; an unreadable market leaves each answer's rivals unread, never none.
    sections.market ?? import("@/lib/market/infer/stored").then(({ readSiteMarket }) => readSiteMarket(siteId)).then((m) => m?.stored.current ?? null, () => null),
  ]);
  if (candidates.length === 0) return;
  sections.pageRivals = market?.rivals ?? null;

  const tracked = trackedQuestions({ selected: Math.max(selected, held), candidates, misses, lastAsked, now: a.startedAt });
  logPageQuestions({
    candidates: candidates.length,
    asking: tracked.asked.length,
    byConsole: tracked.asked.filter((page) => placedByConsole(page, a.startedAt)).length,
    retired: tracked.retired.length,
    waiting: tracked.waiting.length,
    tracked: tracked.tracked,
  });

  // The retirements are recorded whether or not a single question is then
  // asked: a question that has run out of weeks has left the set, and a
  // ceiling that stops the asking does not put it back.
  for (const page of tracked.retired) {
    sections.pageRetired.push({
      publicationId: page.publicationId,
      liveUrl: page.liveUrl,
      question: page.question,
      weeksWithoutMention: misses.get(page.publicationId) ?? PAGE_QUESTION_RETIRE_WEEKS,
    });
  }
  if (tracked.asked.length === 0 || abandoned()) return;

  // Every asked question's slot, on the arm that says we did not get to
  // it — the same shape `askTheTwelve` writes, so a page question a
  // ceiling stopped is `not_attempted` and never a miss.
  for (const [slot, candidate] of tracked.asked.entries()) {
    sections.pageAsked.push({ ...candidate, depth: slotDepth(candidate, slot, a.startedAt) });
    sections.pageSerps.push(unmeasured("not_attempted", at));
    sections.pageBattery.push(noBattery(at));
  }

  let next = 0;
  const engines = newEngineWatch();
  const buyOne = async (): Promise<void> => {
    for (;;) {
      const i = next;
      next += 1;
      const candidate = sections.pageAsked[i];
      if (candidate === undefined) return;
      if (bounds.stopNow() !== null) continue;
      const [serp, battery] = await Promise.all([
        placedByConsole(candidate, a.startedAt)
          ? unmeasured<SerpResult>("not_attempted", at, CONSOLE_READ)
          : attempt("asking_the_twelve", () =>
              serpOrganic(a.cost, {
                query: candidate.search,
                locale: localeOfPass(a),
                mode: "std",
                ...queueOf(parameters),
                loadAsyncAiOverview: parameters.asyncAiOverview && !a.correction,
                scope: cacheScope(a),
                freshnessDays: serpWindowOf(a),
                abortMs: serpAbortFor(bounds, parameters),
                untilMs: untilCeiling(bounds, parameters),
                depth: candidate.depth,
              })
            ),
        askTheBattery(a, askedIn(candidate.question, localeOfPass(a).place), at, engines),
      ]);
      // The same seal the twelve are written under: a late answer is kept,
      // and a composed report is never written into.
      if (sections.sealed) return;
      sections.pageSerps[i] = failed(serp) ? unmeasured("undeterminable", at) : serp;
      sections.pageBattery[i] = battery;
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(parameters.serpFanout, tracked.asked.length) }, () => buyOne())
  );
}

/** One line per pass over the page questions: candidates, slots, those Search Console placed, retired, waiting. No customer, page or question text. */
function logPageQuestions(fields: {
  candidates: number;
  asking: number;
  byConsole: number;
  retired: number;
  waiting: number;
  tracked: number;
}): void {
  console.log(JSON.stringify({ event: "page_questions", ...fields }));
}
