// The `/app` addresses each answer with their own screen, Settings states the account's own choices, and the states of `/app` the
// signed-in account never shows are held to the same checks and axe as every other screen (its own: `no-overflow.test.ts`).
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import {
  getAccountCookie,
  getBaseURL,
  getFreePageAccountCookie,
  getFirstPageAccountCookie,
  getPayingURL,
  getSetupAccountCookie,
  getThinMarketAccountCookie,
  getUnconnectedAccountCookie,
  getWeekZeroAccountCookie,
  withPage,
} from "./browser";
import { COPY } from "@/lib/presentation/copy";
import { FIRST_PAGE_STEPS } from "./first-page-steps";
import { noOverflowCasesFor } from "./no-overflow";
import { reportOn } from "./report";
import { enumerateRoutes, headersFor, urlFor as routeUrl } from "./routes";
import {
  LIVE_ACCOUNT,
  LIVE_DRAFT_ID,
  LIVE_PUBLISHING,
  SETUP_ACCOUNT,
  sql,
  UNCONNECTED_ACCOUNT,
  UNCONNECTED_HOST,
  WEEK_ZERO_ACCOUNT,
} from "./seed";
import { FREE_PAGE_ACCOUNT } from "./seed-free-page";
import { SWEEP_NOW, UNSEEN_DRAFT_ID } from "./seed-rows";
import { FIRST_PAGE_ACCOUNT, FIRST_PAGE_DRAFT_ID } from "./seed-first-page";
import { THIN_MARKET_ACCOUNT } from "./seed-thin-market";
import { widths } from "./widths";

const APP_ROOT = path.resolve(__dirname, "../../../src/app");

/** The four §4.4–§4.7 addresses, taken from the same enumeration
 *  `layout.test.ts` sweeps rather than listed a second time here. */
const routes = enumerateRoutes(APP_ROOT, {
  accountCookie: getAccountCookie(),
}).filter((route) => route.path === "/app" || route.path.startsWith("/app/"));

const byTestId = (id: string): string => `[data-testid="${id}"]`;

/** The owner's walk with a test customer: its first row is what the page finds it by. */
const WALK = "rk-0123456789abcdef.test", WALK_PAGE = { path: "/app/test-customer", cookie: getAccountCookie };
const WALK_WAITS = `${byTestId("test-customer")} p[role=status]`, WALK_PRESS = `${byTestId("test-customer")} button[type=submit]:visible`;
/** What its free page's button does: the test checkout, or nothing yet. */
const TEST_CARD = `${byTestId("test-customer")} p:has-text("4242")`, NO_CHECKOUT = `${byTestId("test-customer")} p:has-text("opens nothing yet")`;

/** The owner's pages for contacts, as rows of `scans`. */
const CONTACTS = ([["bakery", "'written', 'Written', 'Written.'", { page: { question: "Who bakes gluten-free birthday cakes in Leeds?" } }], ["plumber", "'writing', null, null", { choices: ["Who repairs a boiler on a Sunday in Leeds?", "What does a new bathroom tap cost to fit?", "Who clears a blocked drain the same day?"] }], ["cafe", "'writing', null, null", { failure: { reason: "site_unreadable" } }]] as const)
  .map(([name, page, record]) => `('${name}-contact.example', 'first_page', 'done', 'owner', 'linkedin', '${SWEEP_NOW}', ${page}, '${JSON.stringify(record)}'::jsonb)`).join(", ");

/** The dialog that holds the record to paste. */
const openRecord = (page: Page) => page.locator(byTestId("setting-destinations-change")).click();

/** One press on `path` answered with `a`, as a Server Function's own reply (`response.a`): nothing is written, so every width draws it, and the
 *  page's other calls to `path` get their own answers. */
const answerWith = (page: Page, path: string, a: object): Promise<unknown> =>
  page.route(`**${path}`, (route) => (route.request().method() === "POST" ? route.fulfill({ contentType: "text/x-component", body: `0:${JSON.stringify({ a })}\n` }) : route.fallback()), { times: 1 });

/** Connect's press answered as one that found the website live: no address here can be. */
const connect = async (page: Page): Promise<void> => {
  const first = { title: "Where to have breakfast near the station", at: "Tue 8 Sep · 3:00 PM" };
  await answerWith(page, "/setup/connect", { outcome: "asked", state: "live", dns: { state: "points_here" }, first });
  await page.locator(`${byTestId("check-connection")} button`).click();
  await page.locator('[data-line="live"]').waitFor();
};

/** A link into Settings, followed on a phone-high window: once every card has loaded, the card it names opens the screen, on a phone right under the tabs. */
const landsOn = (card: string, cards: readonly string[], follow: (page: Page) => Promise<unknown>) => async (page: Page): Promise<void> => {
  const { width } = page.viewportSize()!;
  await page.setViewportSize({ width, height: 844 });
  await follow(page);
  for (const each of [card, ...cards]) await page.locator(byTestId(each)).waitFor();
  // The tab bar measures itself again once the web font is in.
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForFunction((named) => {
    const top = document.querySelector(named)?.getBoundingClientRect().top;
    return top !== undefined && top >= 0 && top < (window.innerWidth < 640 ? 160 : window.innerHeight / 2);
  }, byTestId(card), { timeout: 5_000 });
  // As the window shows it: the sweep's own picture is of the whole page.
  await page.screenshot({ path: `zz-shots/${card}-lands-${width}px.jpg`, type: "jpeg", quality: 70 });
};

const openPublishing = (page: Page) => page.evaluate(() => (window as unknown as { next: { router: { push(href: string): void } } }).next.router.push("/app/settings/pages#publishing"));

/** The country question where nothing was read yet. */
const READ_LATER = `${byTestId("setup-locale")} option[value=""]`;

/** What the first check read, on a site's row; its competitors are longer than a phone is wide. */
const FIVE = ["harbor-plumbing-heating-and-drainage-services", "emergency-plumbers-and-gas-engineers-near-me", "north-side-boiler-repair-and-installation", "rapid-response-drain-clearance-company", "river-street-plumbing-supplies-and-repairs"].map((name) => `${name}.com`);
const READ_AT = "2026-09-08T10:00:00.000Z";
const readBusiness = (siteId: string, a: { competitors: readonly string[]; looked: boolean; confirmed?: true }): void => {
  const market = { current: { category: "coffee shop" }, adoptedAt: READ_AT, ...(a.looked ? { rivalsCheckedAt: READ_AT } : {}), ...(a.confirmed ? { confirmedAt: SWEEP_NOW } : {}) };
  sql(`update sites set category = 'coffee shop', competitors = '${JSON.stringify(a.competitors)}'::jsonb, market = '${JSON.stringify(market)}'::jsonb where id = '${siteId}';`);
};
const BUSINESS = byTestId("overview-business"), CONFIRM = byTestId("business-check-confirm");
const LINE = { market: byTestId("business-check-market"), sells: byTestId("business-check-sells"), competitors: byTestId("business-check-competitors") };

/** The `/app` states the signed-in account never shows, each with what it must draw, so a sweep of the wrong screen fails. */
const STATES: readonly {
  name: string;
  path?: string;
  cookie: () => string;
  draws: Readonly<Record<string, number>>;
  /** Moves the account's row into the state; the states run in order. */
  before?: () => void;
  open?: (page: Page) => Promise<void>;
  /** Shown by the app that has every Stripe test value. */
  paying?: true;
}[] = [
  { name: "week 0", cookie: getWeekZeroAccountCookie, draws: { [byTestId("overview-tiles")]: 1, [byTestId("overview-connect")]: 0 } },
  { name: "market too small", cookie: getThinMarketAccountCookie, draws: { [byTestId("shell-onboarding-notice")]: 1, [byTestId("category-choice")]: 1 } },
  {
    name: "a page ready to send, one to pick a question for, one never read",
    path: "/app/free-pages",
    cookie: getAccountCookie,
    before: () => sql(`insert into scans (domain, tier, status, came_from, ref, created_at, free_page_state, free_page_title, free_page_markdown, first_page) values ${CONTACTS};`),
    draws: { [`${byTestId("free-pages")} li p[role=status]`]: 3, [`${byTestId("free-pages")} a.font-mono`]: 1, [`${byTestId("free-pages")} input[type=radio]`]: 3, [`${byTestId("free-pages")} li button[type=submit]`]: 2 },
  },
  // The free page goes live at 3:00 PM today, on today's card.
  { name: "first page waiting", cookie: getFirstPageAccountCookie, draws: { [byTestId("overview-connect")]: 0, [byTestId("shell-waiting-when")]: 1 } },
  { name: "first page waiting", path: "/app/calendar", cookie: getFirstPageAccountCookie, draws: { [`${byTestId("calendar-cell-2026-09-08")}:has-text("today, 3:00 PM")`]: 1, [`${byTestId("calendar-cell-2026-09-07")}:has-text("Your setup day."):not(:has(${byTestId("day-state")}))`]: 1, [`${byTestId("calendar-cell-2026-09-09")}:has-text("No page this day, as planned."):not(:has(${byTestId("day-state")}))`]: 1 } },
  { name: "first page waiting", path: `/app/draft/${FIRST_PAGE_DRAFT_ID}`, cookie: getFirstPageAccountCookie, draws: { [byTestId("shell-waiting-when")]: 1 } },
  { name: "a customer at a loss", path: "/app/costs", cookie: getAccountCookie, draws: { [`${byTestId("costs-customers")}:has(.badge-error) ~ ${byTestId("costs-customer")} ~ ${byTestId("costs-figures")}`]: 1 } },
  { name: "first page waiting", path: "/app/settings/pages", cookie: getFirstPageAccountCookie, draws: { [`${byTestId("publishing-timeline")} > li`]: 2 } },
  { name: "connected with a first page waiting", path: "/setup/connect", cookie: getSetupAccountCookie, open: connect, draws: { '[data-line="live"]': 1, [`${byTestId("setup-connect")}[data-live="true"]`]: 1 } },
  {
    name: "address not connected",
    cookie: getUnconnectedAccountCookie,
    draws: {
      [byTestId("overview-connect")]: 1,
      [`${byTestId("dns-record")}[data-host="${UNCONNECTED_HOST}"]`]: 1,
      [byTestId("overview-tiles")]: 0,
      [byTestId("shell-waiting-when")]: 0,
    },
  },
  {
    name: "address pointing elsewhere",
    cookie: getUnconnectedAccountCookie,
    before: () => sql(`update destinations set health_reason = 'dns_elsewhere', hostname_checked_at = '${SWEEP_NOW}' where site_id = '${UNCONNECTED_ACCOUNT.siteId}';`),
    draws: { [byTestId("overview-connect")]: 1, [byTestId("dns-safe")]: 0 },
  },
  {
    name: "address at a named company, checked just now",
    cookie: getUnconnectedAccountCookie,
    paying: true,
    open: async (page) => {
      await page.locator(`${byTestId("dns-guide")}[data-guide="godaddy"]`).waitFor();
      await page.locator(`${byTestId("dns-steps")} > summary`).click();
      await page.locator(byTestId("connect-check")).click();
      await page.locator('[data-line="points_elsewhere"]').waitFor();
    },
    draws: { [`${byTestId("dns-edit")}:visible`]: 1, [`${byTestId("connect-standing")}:visible`]: 0, "[data-line]": 1 },
  },
  {
    name: "connect step with a line already there",
    path: "/setup/connect",
    cookie: getUnconnectedAccountCookie,
    draws: { [byTestId("setup-connect")]: 1, [byTestId("dns-safe")]: 0, [`${byTestId("dns-edit")}:visible`]: 1 },
  },
  {
    name: "the website card a wrong website leads to",
    path: "/setup/connect",
    cookie: getUnconnectedAccountCookie,
    open: landsOn("settings-business", ["settings-competitors", "settings-voice"], (page) => page.locator(byTestId("setup-connect-wrong-site")).click()),
    draws: { [byTestId("settings-business")]: 1 },
  },
  // The address Overview's own link follows: that link needs a page whose publish failed, which no account here has.
  { name: "the publishing card a page that did not go out leads to", cookie: getUnconnectedAccountCookie, open: landsOn("publishing-flow", ["setting-notifications", "settings-link-map"], openPublishing), draws: { [byTestId("publishing-flow")]: 1 } },
  {
    name: "this week with an address not connected",
    path: "/app/calendar",
    cookie: getUnconnectedAccountCookie,
    draws: { [`${byTestId("plan-head-held")} a`]: 1 },
  },
  {
    name: "settings after the website was corrected",
    path: "/app/settings",
    cookie: getUnconnectedAccountCookie,
    open: async (page) => {
      await answerWith(page, "/app/settings", { answer: "saved", said: COPY["settings.market.saved.moved"] });
      await page.locator(byTestId("setting-domain-dialog-change")).click();
      await page.locator(`${byTestId("setting-domain-dialog")} button[type=submit]`).click();
      // Held under the pointer, or it is gone before the picture.
      await page.locator(byTestId("answer-ok")).hover();
    },
    draws: { [byTestId("settings-business")]: 1, "dialog[open]": 0 },
  },
  {
    name: "settings with an address pointing elsewhere",
    path: "/app/settings/pages",
    cookie: getUnconnectedAccountCookie,
    open: openRecord,
    draws: { [`dialog[open] ${byTestId("dns-record")}`]: 1, [byTestId("dns-safe")]: 0 },
  },
  {
    name: "settings with an address not connected",
    path: "/app/settings/pages",
    cookie: getUnconnectedAccountCookie,
    draws: { '[data-testid^="destination-"] .badge': 1 },
  },
  {
    name: "settings with an address checked just now",
    path: "/app/settings/pages",
    cookie: getUnconnectedAccountCookie,
    paying: true,
    open: async (page) => {
      await openRecord(page);
      await page.locator(byTestId("check-connection-press")).click();
      await page.locator('[data-line="points_elsewhere"]').waitFor();
    },
    draws: { "[data-line]": 1, 'dialog[open] p:has-text("to see which"):visible': 0 },
  },
  {
    name: "address being made secure",
    cookie: getUnconnectedAccountCookie,
    before: () => sql(`update destinations set health_reason = 'unreachable' where site_id = '${UNCONNECTED_ACCOUNT.siteId}';`),
    draws: { [byTestId("connect-standing")]: 1, [byTestId("connect-check")]: 1, [byTestId("dns-record")]: 0, [byTestId("web-person")]: 0 },
  },
  {
    name: "settings with an address being made secure",
    path: "/app/settings/pages",
    cookie: getUnconnectedAccountCookie,
    open: openRecord,
    draws: { [`dialog[open] ${byTestId("check-connection")}`]: 1, [byTestId("dns-record")]: 0 },
  },
  {
    // The press stores what it found, so the card that drew no record draws it again.
    name: "address being made secure, then found pointing elsewhere",
    cookie: getUnconnectedAccountCookie,
    paying: true,
    open: async (page) => {
      await page.locator(byTestId("connect-check")).click();
      await page.locator('[data-line="points_elsewhere"]').waitFor();
      await page.locator(`${byTestId("dns-guide")}[data-guide="godaddy"]`).waitFor();
    },
    draws: { [byTestId("dns-record")]: 1, [byTestId("web-person")]: 1, [`${byTestId("connect-standing")}:visible`]: 0 },
  },
  {
    name: "address once live and broken now",
    cookie: getUnconnectedAccountCookie,
    before: () => sql(`update destinations set hostname_state = 'live', health_reason = 'unreachable' where site_id = '${UNCONNECTED_ACCOUNT.siteId}';`),
    open: (page) => page.locator(`${byTestId("dns-steps")} > summary`).click(),
    draws: {
      [byTestId("overview-connect")]: 1,
      [byTestId("dns-wait")]: 0,
      [byTestId("overview-progress-later")]: 0,
    },
  },
  {
    name: "setup from a free page",
    path: "/setup",
    cookie: getFreePageAccountCookie,
    draws: { [byTestId("setup-address-value")]: 1, [READ_LATER]: 0 },
  },
  {
    name: "setup half done in the old steps",
    path: "/setup",
    cookie: getFreePageAccountCookie,
    before: () => sql(`update sites set setup_step = 'publishing', country = 'DE', language = 'de' where id = '${FREE_PAGE_ACCOUNT.siteId}';`),
    draws: { [byTestId("setup-address-value")]: 1, [`${byTestId("setup-locale")} option[value*="DE"]:checked`]: 1 },
  },
  {
    name: "connect from a free page, at the second name",
    path: "/setup/connect",
    cookie: getFreePageAccountCookie,
    before: () =>
      sql(`insert into destinations (site_id, kind, health, health_reason, hostname, hostname_state) values ('${FREE_PAGE_ACCOUNT.siteId}', 'hosted', 'expired', 'dns_unset', 'content-2.${FREE_PAGE_ACCOUNT.domain}', 'pending_dns');
        update sites set setup_completed_at = '${SWEEP_NOW}' where id = '${FREE_PAGE_ACCOUNT.siteId}';`),
    draws: { [byTestId("setup-connect-wrong-site")]: 1, [byTestId("setup-pass-status")]: 0 },
  },
  {
    name: "setup from pricing",
    path: "/setup",
    cookie: getFreePageAccountCookie,
    before: () =>
      sql(`delete from destinations where site_id = '${FREE_PAGE_ACCOUNT.siteId}';
        update sites set domain = null, country = null, language = null, provisioned_from_scan_id = null, setup_completed_at = null where id = '${FREE_PAGE_ACCOUNT.siteId}';`),
    draws: { [`${byTestId("setup-address")} input[name=domain]`]: 1, [READ_LATER]: 1, [byTestId("setup-locale-note")]: 0 },
  },
  {
    name: "setup with no website given",
    path: "/setup",
    cookie: getFreePageAccountCookie,
    open: (page) => page.locator(byTestId("setup-onwards")).click(),
    draws: { [byTestId("setup-address-refusal")]: 1 },
  },
  {
    name: "setup with a website that does not answer",
    path: "/setup",
    cookie: getFreePageAccountCookie,
    open: async (page) => {
      await page.route("**/api/setup", (route) => route.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ ok: false, refused: "invalid_domain" }) }));
      await page.locator("input[name=domain]").fill("cafe-linde.com");
      await page.locator(byTestId("setup-onwards")).click();
      await page.locator(byTestId("setup-address-refusal")).waitFor();
    },
    draws: { [byTestId("setup-address-refusal")]: 1 },
  },
  {
    name: "setup with an address that is none",
    path: "/setup",
    cookie: getFreePageAccountCookie,
    open: async (page) => {
      await page.locator("input[name=domain]").fill("my bakery");
      await page.locator(byTestId("setup-onwards")).click();
      await page.locator(byTestId("setup-address-refusal")).waitFor();
    },
    draws: { [byTestId("setup-address-refusal")]: 1, [byTestId("setup-submit-refusal")]: 0 },
  },
  {
    name: "settings with an address broken now",
    path: "/app/settings/pages",
    cookie: getUnconnectedAccountCookie,
    open: openRecord,
    draws: { [`dialog[open] ${byTestId("dns-record")}`]: 1, [byTestId("dns-wait")]: 0 },
  },
  {
    name: "settings with a long address waiting",
    path: "/app/settings/pages",
    cookie: getUnconnectedAccountCookie,
    before: () => sql(`update destinations set hostname = 'guides.harborplumbing-heating-and-drainage-services.test', hostname_state = 'pending_dns', health_reason = 'dns_unset' where site_id = '${UNCONNECTED_ACCOUNT.siteId}';`),
    // Squeezed by its badges the address would stand one letter a line.
    open: async (page) => {
      const lines = await page.locator(`[data-testid^="destination-"] .font-mono`).first().evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
      expect(lines, "lines the address takes").toBeLessThanOrEqual(4);
    },
    draws: { '[data-testid^="destination-"] .badge': 1 },
  },
  {
    name: "one more thing asked, sent empty",
    path: "/first-page/example-flow-ask-more",
    cookie: getAccountCookie,
    open: async (page) => {
      await page.locator(`${byTestId("flow-ask")} button[type=submit]`).click();
      await page.locator(`${byTestId("flow-ask")} [role=alert]`).waitFor();
    },
    draws: { [`${byTestId("flow-ask")} [role=alert]`]: 1, [`${byTestId("flow-ask")} textarea[aria-invalid]`]: 1 },
  },
  {
    name: "test customer waiting for its website",
    ...WALK_PAGE,
    before: () => sql(`insert into scans (domain, tier, status, created_at) values ('${WALK}', 'first_page', 'done', '${SWEEP_NOW}');`),
    draws: { [WALK_WAITS]: 1, [NO_CHECKOUT]: 1, [TEST_CARD]: 0 },
  },
  {
    name: "test customer whose free page is being written",
    ...WALK_PAGE,
    before: () => sql(`update scans set free_page_state = 'writing', first_page = '{"startedAt":"${SWEEP_NOW}"}' where domain = '${WALK}'; insert into leads (scan_id, email, domain) select id, 'owner+test@example.com', '${WALK}' from scans where domain = '${WALK}';`),
    draws: { [WALK_WAITS]: 1, [`${byTestId("test-customer")} button[aria-haspopup=dialog]`]: 0 },
  },
  {
    name: "test customer with no page to copy",
    ...WALK_PAGE,
    before: () => sql(`update leads set first_page_state = 'abandoned' where domain = '${WALK}';`),
    draws: { [WALK_WAITS]: 1, [`${byTestId("test-customer")} button[aria-haspopup=dialog]`]: 1 },
  },
  {
    name: "test customer at a follow-up mail, able to pay",
    ...WALK_PAGE,
    paying: true,
    before: () => sql(`update leads set first_page_state = 'sent', sequence_state = 'waiting', next_touch_at = '2026-09-10T08:00:00.000Z' where domain = '${WALK}';`),
    draws: { [WALK_PRESS]: 1, [TEST_CARD]: 1, [NO_CHECKOUT]: 0 },
  },
  {
    name: "test customer at its next step",
    ...WALK_PAGE,
    before: () => sql(`update leads set sequence_state = 'finished' where domain = '${WALK}'; insert into ops_events (kind, code, read, at) values ('test_customer_unstored', 'free_page', '${WALK}', '${SWEEP_NOW}');`),
    draws: { [WALK_PRESS]: 1, [NO_CHECKOUT]: 1, [`${byTestId("test-customer")} dialog[open]`]: 0 },
  },
  {
    name: "test customer about to be deleted",
    ...WALK_PAGE,
    open: (page) => page.locator(`${byTestId("test-customer")} button[aria-haspopup=dialog]`).click(),
    draws: { [`${byTestId("test-customer")} dialog[open]`]: 1 },
  },
  {
    name: "test customer ready to pay",
    ...WALK_PAGE,
    paying: true,
    draws: { [WALK_PRESS]: 0, [TEST_CARD]: 1, [`${byTestId("test-customer")} ${byTestId("dns-copy")}`]: 2 },
  },
  {
    name: "test customer with its checkout open",
    ...WALK_PAGE,
    paying: true,
    before: () => sql(`insert into ops_events (kind, code, read, at) values ('test_checkout', '${WALK}', 'cs_test_open', '${SWEEP_NOW}');`),
    draws: { [`${WALK_WAITS}:has-text("The checkout is open")`]: 1, [TEST_CARD]: 1 },
  },
  {
    name: "test customer whose payment is in",
    ...WALK_PAGE,
    paying: true,
    before: () => sql(`update ops_events set read = 'cs_test_paid' where kind = 'test_checkout' and code = '${WALK}';`),
    draws: { [`${WALK_WAITS}:has-text("The test payment is in")`]: 1, [TEST_CARD]: 0 },
  },
  {
    name: "test customer whose account is open",
    ...WALK_PAGE,
    paying: true,
    before: () =>
      sql(`with opened as (insert into users (email, plan_status, paid_through) values ('owner+test-' || left(encode(sha256('${WALK}'::bytea), 'hex'), 8) || '@example.com', 'active', '2026-10-08T12:00:00.000Z') returning id)
        insert into sites (user_id, domain, timezone, is_test, created_at) select id, '${WALK}', 'Europe/Berlin', true, '${SWEEP_NOW}' from opened;`),
    draws: { [WALK_PRESS]: 1, [TEST_CARD]: 0, [NO_CHECKOUT]: 0 },
  },
  {
    name: "business read, five competitors, first page waiting",
    cookie: getFirstPageAccountCookie,
    before: () => {
      readBusiness(FIRST_PAGE_ACCOUNT.siteId, { competitors: FIVE, looked: true });
      sql(`insert into site_profiles (domain, products) values ('${FIRST_PAGE_ACCOUNT.domain}', '["Coffee","Cakes","Breakfast","Office catering"]'::jsonb) on conflict (domain) do update set products = excluded.products;
        update drafts set meta = meta - 'free_page' where id = '${FIRST_PAGE_DRAFT_ID}';`);
    },
    draws: { [BUSINESS]: 1, [`${LINE.competitors} li`]: 5, [`${LINE.sells}:has-text("+2")`]: 1, [`${byTestId("business-check-page")} a`]: 1 },
  },
  {
    name: "business not confirmed, as the press could not be saved",
    cookie: getFirstPageAccountCookie,
    open: async (page) => {
      await page.route("**/app", (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));
      await page.locator(CONFIRM).click();
      await page.locator(byTestId("business-check-refused")).waitFor();
    },
    draws: { [BUSINESS]: 1, [byTestId("business-check-refused")]: 1 },
  },
  {
    name: "business read, nothing sold and no competitor found",
    cookie: getFirstPageAccountCookie,
    before: () => {
      readBusiness(FIRST_PAGE_ACCOUNT.siteId, { competitors: [], looked: true });
      sql(`update site_profiles set products = '[]'::jsonb where domain = '${FIRST_PAGE_ACCOUNT.domain}'; update drafts set meta = meta || '{"free_page":true}' where id = '${FIRST_PAGE_DRAFT_ID}';`);
    },
    draws: { [`${LINE.sells}:has-text("We couldn’t tell from your website.")`]: 1, [`${LINE.competitors}:has-text("We found none.")`]: 1, [byTestId("business-check-page")]: 0 },
  },
  {
    name: "business read, competitors not checked yet",
    cookie: getFirstPageAccountCookie,
    before: () => readBusiness(FIRST_PAGE_ACCOUNT.siteId, { competitors: [], looked: false }),
    draws: { [`${LINE.competitors}:has-text("We look again on Mon 14 Sep.")`]: 1 },
  },
  { name: "business confirmed", cookie: getFirstPageAccountCookie, before: () => readBusiness(FIRST_PAGE_ACCOUNT.siteId, { competitors: FIVE, looked: true, confirmed: true }), draws: { [BUSINESS]: 0, [byTestId("overview-head")]: 1 } },
  {
    name: "business read, address not connected",
    cookie: getUnconnectedAccountCookie,
    before: () => readBusiness(UNCONNECTED_ACCOUNT.siteId, { competitors: FIVE.slice(0, 2), looked: true }),
    draws: { [`${byTestId("overview-connect")} ~ ${BUSINESS} ~ ${byTestId("overview-waiting")}`]: 1, [`${LINE.competitors} li`]: 2 },
  },
  {
    name: "business read, market too small",
    cookie: getThinMarketAccountCookie,
    before: () => readBusiness(THIN_MARKET_ACCOUNT.siteId, { competitors: [], looked: true }),
    draws: { [BUSINESS]: 0, [byTestId("category-choice")]: 1 },
  },
  ...FIRST_PAGE_STEPS,
];

/** Past this a live `/app` screen is a hang: generous against a cold server, short against a read that never answers. */
const LIVE_NAVIGATION_MS = 15_000;

/** The whole `it`, including a Chromium launch. `layout.test.ts` states
 *  why this is far wider than the navigation bound above. */
const PER_ROUTE_BROWSER_MS = 60_000;

function urlFor(route: { path: string; host?: string }, baseURL = getBaseURL()): string {
  if (!baseURL) {
    throw new Error(
      "tests/ui/layout/live-account.test.ts: a route was enumerated but no app server is running."
    );
  }
  return routeUrl(baseURL, route);
}

describe(`the signed-in account — ${routes.length} route(s)`, () => {
  // The list grows with the tree, so the sweep reaching a new screen is something somebody decides here.
  it("every address of the account tree is what is swept, and they are enumerated not listed", () => {
    expect(routes.map((route) => route.path).sort()).toEqual([
      "/app",
      "/app/calendar",
      "/app/costs",
      `/app/draft/${LIVE_DRAFT_ID}`,
      `/app/draft/${UNSEEN_DRAFT_ID}`,
      "/app/free-pages",
      "/app/issues",
      "/app/pages",
      "/app/review",
      "/app/rivals",
      "/app/settings",
      "/app/settings/account",
      "/app/settings/pages",
      "/app/test-customer",
    ]);
  });

  it(
    "each address answers itself with its own screen — not a redirect, and not an error page",
    async () => {
      // An address that redirects lands elsewhere, and a page that throws is answered at its own address by Next's error document,
      // which has neither the app's screen root nor its stylesheet: so all three are read.
      for (const route of routes) {
        const answer = await withPage(
          widths()[0],
          async (page) => {
            await page.goto(urlFor(route), { timeout: LIVE_NAVIGATION_MS });
            return {
              landed: new URL(page.url()).pathname,
              screenRoots: await page.evaluate(
                () => document.querySelectorAll("[data-surface]").length
              ),
              typeFloor: await page.evaluate(() =>
                getComputedStyle(document.documentElement).getPropertyValue("--t-eyebrow").trim()
              ),
            };
          },
          headersFor(route)
        );
        expect(answer.landed, `${route.path} did not answer itself`).toBe(route.path);
        expect(
          answer.screenRoots,
          `${route.path} answered with no screen root — Next's error page, not this app's`
        ).toBe(1);
        expect(
          answer.typeFloor,
          `${route.path} answered a document with no app stylesheet on it`
        ).not.toBe("");
      }
    },
    PER_ROUTE_BROWSER_MS * 4
  );

  it(
    "Settings states the settings this account chose, read from its row (#228)",
    async () => {
      async function textOf(path: string): Promise<string> {
        return withPage(
          widths()[0],
          async (page) => {
            await page.goto(`${getBaseURL()}${path}`, { timeout: LIVE_NAVIGATION_MS });
            return page.evaluate(() => document.body.innerText);
          },
          headersFor({ path, cookie: getAccountCookie() })
        );
      }

      // Chosen, and seeded as such: the veto window, and the publish time its line shows in the boards' form.
      const publishing = await textOf("/app/settings/pages");
      expect(publishing).toContain(String(LIVE_PUBLISHING.vetoHours));
      expect(publishing).toContain("7:30 AM");

      expect(await textOf("/app/settings")).toContain(LIVE_ACCOUNT.domain);
    },
    PER_ROUTE_BROWSER_MS * 3
  );
});

describe("a customer's first week, and a market too small", () => {
  it("the seeded accounts are distinct users, sites and domains", () => {
    const accounts = [LIVE_ACCOUNT, SETUP_ACCOUNT, WEEK_ZERO_ACCOUNT, UNCONNECTED_ACCOUNT, THIN_MARKET_ACCOUNT, FIRST_PAGE_ACCOUNT];
    expect(new Set(accounts.map((a) => a.userId)).size).toBe(accounts.length);
    expect(new Set(accounts.map((a) => a.siteId)).size).toBe(accounts.length);
    expect(new Set(accounts.map((a) => a.domain)).size).toBe(accounts.length);
  });

  for (const state of STATES) {
    describe(state.name, () => {
      if (state.before) beforeAll(state.before);

      // The main sweep's own widths, themes, checks and axe.
      const screen = state.path ?? "/app";
      for (const { width, themes } of noOverflowCasesFor(screen)) {
        it.concurrent(
          `${screen}, ${state.name} @ ${width}px, ${themes.join(" and ")}`,
          async () => {
            const route = { path: screen, cookie: state.cookie() };
            const seen = await withPage(
              width,
              async (page) => {
                const offenders: string[] = [];
                for (const theme of themes) offenders.push(...(await reportOn(page, urlFor(route, state.paying ? getPayingURL() : getBaseURL()), theme, `${screen}, ${state.name}`, state.open)));
                const drawn: Record<string, number> = {};
                for (const selector of Object.keys(state.draws)) drawn[selector] = await page.locator(selector).count();
                return { drawn, offenders };
              },
              headersFor(route)
            );
            expect(seen).toEqual({ drawn: state.draws, offenders: [] });
          },
          PER_ROUTE_BROWSER_MS * themes.length
        );
      }
    });
  }
});
