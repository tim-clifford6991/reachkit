// The first page's steps on Overview, swept in order by `live-account.test.ts`.
import { expect } from "vitest";
import type { Page } from "playwright";
import { getFirstPageAccountCookie, getUnconnectedAccountCookie } from "./browser";
import { seedDeepReport, sql, UNCONNECTED_ACCOUNT } from "./seed";
import { FIRST_PAGE_ACCOUNT, FIRST_PAGE_DRAFT_ID } from "./seed-first-page";

const byTestId = (id: string): string => `[data-testid="${id}"]`;
const STEPS = byTestId("first-page-notice"), NOTICE = byTestId("shell-onboarding-notice");
const DRAFT = `/app/draft/${FIRST_PAGE_DRAFT_ID}`, OLD_PRICE = "Breakfast with coffee costs €9 every day until eleven.";
const ASKED = [{ question: "What does breakfast cost?", answer: OLD_PRICE }, { question: "Can we book a table for six people before the first train leaves?", answer: "Yes, call us the day before." }];
const HELD = `${byTestId("draft-rules-held")}:has-text("${OLD_PRICE}")`;
const stepsOf = (siteId: string, set: string): unknown => sql(`update sites set ${set} where id = '${siteId}';`);

/** A pass that completed, as it leaves the site: its report, and its steps at `step`. */
const completed = (account: typeof FIRST_PAGE_ACCOUNT, step: string, released = "now()"): void => {
  seedDeepReport(account);
  stepsOf(account.siteId, `setup_stage = null, setup_step = '${step}', setup_released_at = ${released}, setup_released_reason = 'completed'`);
};

/** The pass answers that everything finished, and each step left is ticked on its own, in order. */
const tickedInTurn = async (page: Page): Promise<void> => {
  const progress = "**/api/setup/progress";
  // The other theme's turn left its answer on this page.
  await page.unroute(progress);
  await page.reload();
  await page.evaluate((card) => {
    const seen: number[] = [], count = () => document.querySelectorAll(`${card} [data-state=done]`).length;
    seen.push(count());
    new MutationObserver(() => count() !== seen.at(-1) && seen.push(count())).observe(document.body, { subtree: true, childList: true, attributes: true });
    Object.assign(window, { seen });
  }, STEPS);
  await page.route(progress, (route) => route.fulfill({ json: { running: false, degraded: false, steps: "finished" } }));
  await page.locator(`${STEPS}[data-completed=true]`).waitFor();
  expect(await page.evaluate(() => (window as unknown as { seen: number[] }).seen), "steps ticked").toEqual([2, 3, 4, 5]);
};

export const FIRST_PAGE_STEPS: readonly { name: string; path?: string; cookie: () => string; draws: Readonly<Record<string, number>>; before?: () => void; open?: (page: Page) => Promise<void> }[] = [
  {
    // The deadline is read on the real clock, so an earlier visit released this site; here setup finished just now.
    name: "first page's steps under way",
    cookie: getFirstPageAccountCookie,
    before: () => stepsOf(FIRST_PAGE_ACCOUNT.siteId, "setup_completed_at = now(), setup_released_at = null, setup_released_reason = null, setup_stage = 'asking_the_twelve'"),
    draws: { [`${STEPS} [data-state=done]`]: 2, [`${STEPS} [data-state=now]`]: 1, [byTestId("first-page-close")]: 0, [`${byTestId("shell-onboarding")}[data-step=finding_pages]`]: 1 },
  },
  {
    name: "first page's steps, all finished between two reads",
    cookie: getFirstPageAccountCookie,
    open: tickedInTurn,
    draws: { [`${STEPS}[data-completed=true] [data-state=done]`]: 5, [byTestId("first-page-close")]: 1 },
  },
  {
    name: "first page's steps, a close that failed",
    cookie: getFirstPageAccountCookie,
    before: () => completed(FIRST_PAGE_ACCOUNT, "first_page_finished"),
    open: async (page) => {
      await page.route("**/app", (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));
      await page.locator(byTestId("first-page-close")).click();
      await page.locator(`${STEPS} .text-error:not(:empty)`).waitFor();
    },
    draws: { [NOTICE]: 0, [`${STEPS}[data-completed=true] .text-error:not(:empty)`]: 1, [byTestId("first-page-close")]: 1 },
  },
  {
    // Released by the ten-minute deadline with its page still being written.
    name: "first page's steps past the deadline",
    cookie: getFirstPageAccountCookie,
    before: () => stepsOf(FIRST_PAGE_ACCOUNT.siteId, `setup_step = null, setup_stage = 'writing_first_draft', setup_released_reason = 'deadline', setup_stage_times = jsonb_build_object('reading_your_site', now() - interval '20 minutes')`),
    draws: { [`${STEPS} [data-state=done]`]: 3, [byTestId("shell-onboarding")]: 1 },
  },
  {
    name: "first page not written in a day",
    cookie: getFirstPageAccountCookie,
    before: () => completed(FIRST_PAGE_ACCOUNT, "first_page_waiting", "now() - interval '25 hours'"),
    draws: { [NOTICE]: 0, [`${STEPS} li`]: 0, [byTestId("first-page-close")]: 1 },
  },
  {
    name: "first pass ended short",
    cookie: getFirstPageAccountCookie,
    before: () => {
      sql(`update scans set report = null where site_id = '${FIRST_PAGE_ACCOUNT.siteId}';`);
      stepsOf(FIRST_PAGE_ACCOUNT.siteId, "setup_step = null, setup_released_reason = 'failed'");
    },
    draws: { [STEPS]: 0, [byTestId("shell-onboarding-notice")]: 1 },
  },
  {
    name: "first page's steps under way with an address not connected",
    cookie: getUnconnectedAccountCookie,
    before: () => stepsOf(UNCONNECTED_ACCOUNT.siteId, "setup_completed_at = now(), setup_released_at = null, setup_released_reason = null, setup_stage = 'writing_first_draft'"),
    draws: { [`${STEPS} ~ ${byTestId("overview-connect")}`]: 1, [`${STEPS} [data-state=done]`]: 3 },
  },
  {
    // The check is over and only the page is to come, so a correction can still reach it.
    name: "check over, first page not written yet, with an address not connected",
    cookie: getUnconnectedAccountCookie,
    before: () => completed(UNCONNECTED_ACCOUNT, "first_page_waiting"),
    draws: { [`${STEPS}[data-completed=false] ~ ${byTestId("overview-connect")} ~ ${byTestId("overview-business")} ~ ${byTestId("overview-waiting")}`]: 1, [`${STEPS} [data-state=now]`]: 1 },
  },
  {
    // The old price is corrected in the text and left in an answer: the notice still names the sentence.
    name: "page held for a sentence left in an answer",
    path: DRAFT,
    cookie: getFirstPageAccountCookie,
    before: () => sql(`update drafts set hard_rules_passed = false, rule_failures = '[{"rule":"grounding"}]'::jsonb, grounded_fact = '${JSON.stringify({ passage: OLD_PRICE, url: `https://${FIRST_PAGE_ACCOUNT.domain}/menu`, readAt: "2026-09-07T20:05:00.000Z" })}'::jsonb, meta = meta || '${JSON.stringify({ faq: ASKED })}'::jsonb where id = '${FIRST_PAGE_DRAFT_ID}';`),
    open: async (page) => void (await Promise.all([page.waitForEvent("popup"), page.locator(`${byTestId("draft-body")} footer a`).first().click()])),
    draws: { [HELD]: 1, [`${byTestId("draft-body")}:has-text("${ASKED[1]!.question}")`]: 1 },
  },
  {
    name: "editor with questions, held, and a save refused after Done",
    path: DRAFT,
    cookie: getFirstPageAccountCookie,
    open: async (page) => {
      await page.locator(byTestId("draft-action-draft.action.edit")).click();
      await page.route(`**${DRAFT}`, (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));
      await page.locator(byTestId("draft-editor-description")).fill("Words a save refuses.");
      await page.locator(byTestId("draft-edit-done")).click();
      await page.locator(byTestId("draft-edit-state-unsaved")).waitFor();
    },
    draws: { [byTestId("draft-rules-held")]: 1, ".cm-content": 1, [`${byTestId("draft-editor-questions")} textarea`]: 4 },
  },
  {
    name: "first page's steps completed with an address not connected",
    cookie: getUnconnectedAccountCookie,
    before: () => completed(UNCONNECTED_ACCOUNT, "first_page_finished"),
    draws: { [NOTICE]: 0, [`${STEPS}[data-completed=true] ~ ${byTestId("overview-connect")} ~ ${byTestId("overview-business")} ~ ${byTestId("overview-waiting")}`]: 1 },
  },
];
