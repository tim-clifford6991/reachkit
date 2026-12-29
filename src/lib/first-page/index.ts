// SPEC §2 — the free first page: from a website alone, the best customer question none of its pages answers, and one finished
// page for it from the site's own facts. The one entry; what is around it (leads, screens, mails) is the caller's.
import { FREE_DAY_C } from "@/lib/config/constants";
import { now } from "@/lib/config/now";
import { withCostContext, type CostContext } from "@/lib/costs";
import { readDayCeilingCents, readDaySpendCents, readFreeDaySpendCents } from "@/lib/costs/daily";
import { killSwitchEngaged } from "@/jobs/kill-switch";
import { DRAFT_POLICY_VERSION } from "@/lib/generate/cost";
import { parseDomain } from "@/lib/scan/domain";
import { isTestCustomer } from "@/lib/test-customer/mark";
import { askChatGpt } from "./chatgpt";
import { briefOf, writeFirstPage, type Brief, type Written } from "./page";
import { chooseQuestion, withPick, type Chosen } from "./question";
import { otherScript, readSite, toldSite, type SiteRead } from "./read";
import type { ChatGptAnswer, FirstPageFailure, FirstPageInput, FirstPageResult, FirstPageStage } from "./types";

export type { ChatGptAnswer, FirstPage, FirstPageBusiness, FirstPageFailure, FirstPageInput, FirstPageResult, FirstPageSaved, FirstPageStage } from "./types";

/** What a run keeps. Each model answer is also served again from the ledger for the same input, so this need not hold them all. */
interface Kept {
  site?: SiteRead;
  chosen?: Chosen;
  brief?: Brief;
  chatgpt?: ChatGptAnswer;
  page?: Written;
}

/** One website, its best open question and one finished page for it. Safe to call again with what it saved. */
export async function firstPage(a: FirstPageInput): Promise<FirstPageResult> {
  const parsed = parseDomain(a.website);
  if (!parsed.ok) return failure("site_unreadable", "That is not a website's address.", "no", 0);
  if (isTestCustomer(parsed.domain)) return (await import("@/lib/test-customer/stored")).storedFirstPage(a, parsed.domain);
  return withCostContext({ scanId: a.scanId, cap: "FIRST_PAGE", policyVersion: DRAFT_POLICY_VERSION, rollUp: "add" }, (c) => run(c, a, parsed.domain));
}

const failure = (reason: FirstPageFailure["reason"], why: string, retry: FirstPageFailure["retry"], cents: number): FirstPageFailure => ({ kind: "failed", reason, why, retry, cents });

/** A call that did not answer: refused for money, by the day or by this page's own 45¢, or lost. */
async function unanswered(c: CostContext, refused: boolean): Promise<FirstPageFailure> {
  if (!refused) return failure("no_answer", "A model did not answer.", "now", c.spentCents());
  const [free, day, ceiling] = await Promise.all([readFreeDaySpendCents(now()), readDaySpendCents(now()), readDayCeilingCents(now())]);
  // An unread ledger holds every call, as a full day does, and is read again the next day.
  if (killSwitchEngaged() || free === null || day === null || free >= FREE_DAY_C || day >= ceiling) return failure("day_budget_used", "The day's budget for free pages is used.", "tomorrow", c.spentCents());
  return failure("page_budget_used", "This page's own budget is used.", "no", c.spentCents());
}

async function run(c: CostContext, a: FirstPageInput, domain: string): Promise<FirstPageResult> {
  // What was kept for the site is not the visitor's own words, nor the other way round.
  const before = (a.saved ?? {}) as Kept;
  const told = a.sentence !== undefined && a.sentence.trim() !== "";
  const kept: Kept = before.site === undefined || (before.site.told === true) === told ? { ...before } : {};
  // Two steps run together, and what each tells and keeps arrives in one order.
  let last: Promise<void> = Promise.resolve();
  const inTurn = (act: () => Promise<void>): Promise<void> => (last = last.then(act));
  const tell = (stage: FirstPageStage) => inTurn(() => a.onStage(stage));
  const keep = (part: Partial<Kept>) => inTurn(() => a.save({ version: 1, ...Object.assign(kept, part) }));

  if (kept.site === undefined) {
    let heard = 0;
    const site = told
      ? await toldSite(domain, a.sentence!, now(), before.site?.told === true ? undefined : before.site)
      : await readSite(c, domain, { mayRender: a.upTo !== "read", onPages: (pages) => void tell({ at: "reading", pages: (heard = pages) }).catch(() => undefined) });
    if (site !== null && site !== "needs_rendering" && otherScript(site.pages)) return failure("site_unreadable", "The text is in a script none of our languages is written in.", "no", c.spentCents());
    if (site === null) return failure("site_unreadable", "The website could not be read.", "no", c.spentCents());
    if (site === "needs_rendering") {
      await tell({ done: "read", pages: heard });
      return { kind: "read", pages: heard };
    }
    await keep({ site });
  }
  const site = kept.site!;
  const pages = site.told === true ? 0 : site.pages.length;
  await tell({ done: "read", pages });
  if (a.upTo === "read") return { kind: "read", pages };

  if (kept.chosen === undefined) {
    const read = await chooseQuestion(c, site);
    if (read.kind === "unmeasured") return unanswered(c, read.reason === "not_attempted");
    if (read.value.chosen === null) return failure("no_question", "Every question this website has facts for is answered by one of its pages, or it holds too few facts to answer one.", "no", c.spentCents());
    await keep({ chosen: read.value.chosen });
  }
  const pick = kept.chosen!.next?.find((each) => each.question === a.pick);
  if (pick !== undefined) {
    // What was made for the other question is not this one's.
    for (const part of ["brief", "chatgpt", "page"] as const) delete kept[part];
    await keep({ chosen: withPick(kept.chosen!, pick) });
  }
  const chosen = kept.chosen!;
  const { question, nextQuestions, business } = chosen;
  await tell({ done: "question", question, pagesChecked: pages });
  if (a.upTo === "question") return { kind: "question", question, nextQuestions, options: [question, ...(chosen.next ?? []).map((each) => each.question)], business, cents: c.spentCents() };

  if (kept.brief === undefined) await keep({ brief: briefOf(site, chosen, now()) });
  const asking = (async () => {
    // An answer that failed is none, and never the page's failure.
    const chatgpt = kept.chatgpt ?? (await askChatGpt(c, question, business).catch(() => null));
    if (chatgpt !== null && kept.chatgpt === undefined) await keep({ chatgpt });
    await tell({ done: "asked", chatgpt });
    return chatgpt;
  })();
  const writing = async (): Promise<FirstPageFailure | null> => {
    if (kept.page !== undefined) return tell({ done: "written" }).then(() => null);
    // Whether the writing's last call was refused for money: a call of the ChatGPT step that was is not why this one ended.
    let refused = false;
    const own: CostContext = { ...c, recordFetch: async (call) => c.recordFetch(call).then((got) => ((refused = "skipped" in got), got)) };
    const written = await writeFirstPage(own, { scanId: a.scanId, site, chosen, brief: kept.brief!, onWritten: () => tell({ done: "written" }) });
    if ("unjudged" in written) return unanswered(c, refused || c.capHit());
    if ("page" in written) return keep({ page: written.page }).then(() => null);
    const { outcome } = written;
    if (outcome.reason === "step_failed") return unanswered(c, refused || c.capHit());
    // A fix there was no time for is made by the next run, which is served the write it has.
    if (outcome.stop !== undefined) return unanswered(c, outcome.stop === "budget");
    return failure("stopped_by_check", `The page was stopped by: ${outcome.failed.map((each) => each.rule).join(", ")}.`, "no", c.spentCents());
  };
  const [failed, chatgpt] = await Promise.all([writing(), asking]);
  if (failed !== null) return failed;
  await tell({ done: "checked" });
  return { kind: "page", page: { question, nextQuestions, laterQuestions: chosen.laterQuestions, chatgpt, business, cents: c.spentCents(), ...kept.page! } };
}
