// The screens of a business whose homepage we keep, from setup to the live page, swept in order by `live-account.test.ts`.
import type { Page } from "playwright";
import { getHomepageAccountCookie } from "./browser";
import { settleForMeasurement } from "./no-overflow";
import { answerWith } from "./report";
import { sql } from "./seed";
import { HOMEPAGE_ACCOUNT } from "./seed-homepage";

const byTestId = (id: string): string => `[data-testid="${id}"]`;
const TO_CONFIRM = "confirm_by = now() + interval '12 days', offline_at = null", SWITCHED_OFF = "confirm_by = now() - interval '1 day', offline_at = now()";
const { siteId, domain } = HOMEPAGE_ACCOUNT;

/** A phone narrower than the sweep's own: a picture of its own, and nothing wider than the window. */
const narrow = (name: string) => async (page: Page): Promise<void> => {
  const window = page.viewportSize()!;
  if (window.width !== 390) return;
  await page.setViewportSize({ width: 320, height: 2400 });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  await page.screenshot({ path: `zz-shots/${name}-320px.jpg`, type: "jpeg", quality: 70 });
  await page.setViewportSize(window);
  if (wide > 320) throw new Error(`${name} is ${wide}px wide at 320`);
};

const ANSWERS = {
  own: {
    name: "Corner Bakery", place: "Austin", phone: "(512) 555-0142", address: "1200 South Congress Avenue, Austin, TX 78704", area: "South Austin and Travis Heights", hours: "Tue to Fri 7 am to 4 pm\nSat and Sun 8 am to 2 pm",
    offers: [{ name: "Country sourdough", price: "$9" }, { name: "Butter croissant", price: "$4.50" }, { name: "Birthday cakes to order", price: "from $48" }, { name: "Gluten-free almond torte" }],
    asks: [{ question: "Can I order a cake for the weekend?", answer: "Yes. Call us by Thursday noon and pick it up on Saturday." }, { question: "Do you have gluten-free bread?", answer: "On Wednesdays and Saturdays. We bake it first, in its own pans." }],
  },
};
const saved = (): unknown =>
  sql(
    `update sites set country = 'US', language = 'en', timezone = 'America/Chicago', setup_completed_at = now(), market = '{"homepage":{"kind":"shop"}}'::jsonb where id = '${siteId}'; ` +
      `insert into site_profile_edits (site_id, job, answers) values ('${siteId}', 'Sourdough, pastries and cakes, baked here every morning.', '${JSON.stringify(ANSWERS)}'::jsonb);`
  );
const ORDER = "00000000-0000-0000-0000-0000000000cd", OWNER = { firstName: "Maria", lastName: "Lopez", email: "layout-sweep-homepage@example.com", phone: "+15125550142", address1: "1200 South Congress Avenue", city: "Austin", state: "Texas", zip: "78704", country: "US" };
/** A name as long as one may be, paid for and not yet registered to anybody. */
const paid = (): unknown => sql(`insert into name_orders (id, user_id, email, name, quote_usd, next_usd, state, paid_eur, invoice_id, paid_at) values ('${ORDER}', '${HOMEPAGE_ACCOUNT.userId}', '${OWNER.email}', 'the-corner-bakery-and-coffee-house-by-the-old-water-tower-austin.com', 11.9, 11.9, 'paid', 23, 'in_layout', now());`);
const order = (set: string) => ({ before: () => void sql(`update name_orders set ${set} where id = '${ORDER}';`) });
const named = (): unknown =>
  sql(
    `update sites set domain = '${domain}', market = '{"homepage":{"kind":"shop","colour":"#8a4b2a"}}'::jsonb where id = '${siteId}'; ` +
      `insert into destinations (site_id, kind, health, hostname, hostname_state) values ('${siteId}', 'hosted', 'expired', '${domain}', 'pending_dns');`
  );
const answered = (answers: string): unknown => sql(`update site_profile_edits set answers = ${answers} where site_id = '${siteId}';`);
const put = (): unknown => sql(`update sites set market = jsonb_set(market, '{homepage,approved}', 'true') where id = '${siteId}';`);
const live = (): unknown =>
  sql(
    `update sites set market = '{"homepage":{"kind":"shop","colour":"#8a4b2a","approved":true}}'::jsonb where id = '${siteId}'; ` +
      `update destinations set health = 'ok', hostname_state = 'live' where site_id = '${siteId}';`
  );

/** `press`: what is pressed before the screen is measured. */
const state = (name: string, path: string, draws: Readonly<Record<string, number>>, { press, ...more }: { before?: () => void; host?: string; press?: (page: Page) => Promise<unknown> } = {}) => {
  const narrowed = narrow(`${path} ${name}`.replace(/[^a-z]+/g, "-").replace(/^-/, ""));
  return { name, path, cookie: getHomepageAccountCookie, draws, open: async (page: Page) => { await press?.(page); await narrowed(page); }, ...more };
};

const CARD = byTestId("overview-site-lost"), SAID = `${CARD} [role=status]`;
const press = (page: Page, name: RegExp) => page.getByRole("button", { name }).click();
const CHOICES = [{ name: "corner-bakery-and-coffee-house-south-austin.com", first: 23, later: 23 }, { name: "cornerbakeryaustin.net", first: 21, later: 27 }, { name: "cornerbakery-austin.shop", first: 6, later: 77 }];
const listed = async (page: Page): Promise<void> => {
  await answerWith(page, "/app", CHOICES);
  await press(page, /^Choose Another Name$/);
  await page.locator(`${CARD} input[type=radio]`).last().check();
};
const took = (answer: string, after: string) => async (page: Page): Promise<void> => {
  await listed(page);
  // The last one registered answers first, and only once.
  await answerWith(page, "/app", CHOICES);
  await answerWith(page, "/app", answer);
  await press(page, /^Use This Name$/);
  await page.locator(after).waitFor();
};
const asksBack = (page: Page) => press(page, /^Get €/);
const back = (answer: boolean, after: string) => async (page: Page): Promise<void> => {
  await asksBack(page);
  await answerWith(page, "/app", answer);
  await press(page, /^Get Everything Back$/);
  await page.locator(after).waitFor();
};
/** The last field of a phone-high window, reached by the keyboard, stands clear of the bar at the foot. */
const hoursClear = async (page: Page): Promise<void> => {
  const window = page.viewportSize()!;
  await page.setViewportSize({ width: window.width, height: 700 });
  await page.locator("input[name=address]").focus();
  await page.keyboard.press("Tab");
  const [field, bar] = await page.evaluate(() => [document.activeElement!.getBoundingClientRect().bottom, document.querySelector("footer")!.getBoundingClientRect().top]);
  await page.setViewportSize(window);
  if (field! > bar!) throw new Error(`the field in use ends at ${field}px, under the bar at ${bar}px`);
};
/** Setup opened again with the session stored, as a browser holds it: Chromium drops an injected one on a redirect. */
const setupAgain = async (page: Page): Promise<void> => {
  const { origin } = new URL(page.url());
  await page.context().addCookies(getHomepageAccountCookie().split("; ").map((each) => ({ name: each.slice(0, each.indexOf("=")), value: each.slice(each.indexOf("=") + 1), url: origin })));
  await page.goto(`${origin}/setup`);
  await page.locator(byTestId("overview")).waitFor();
  await settleForMeasurement(page);
};
const SAVED = `${SAID}:has-text("Saved.")`, ASKED = `${SAID}:has-text("refunding")`, FAILED = `${CARD} [role=alert]`;
const NO_NEEDS = 'h1:has-text("Nothing Needs You")';
const refusedAs = (detail: string) => order(`held_because = 'contact.${detail}', held_at = now()`);

export const HOMEPAGE_STATES = [
  state("homepage setup", "/setup", { [byTestId("setup-business")]: 1, [byTestId("setup-onwards")]: 1 }, { press: hoursClear }),
  state("homepage before its name", "/app", { [byTestId("overview-site-waiting")]: 1, [byTestId("overview-connect")]: 0, [byTestId("shell-domain")]: 0 }, { before: () => void saved() }),
  state("name without its owner", "/setup/owner", { [byTestId("setup-owner")]: 1, [byTestId("setup-owner-save")]: 1 }, { before: () => void paid() }),
  state("name without its owner", "/app", { [byTestId("overview-site-unfinished")]: 1 }),
  state("name with a refused detail", "/setup/owner", { [byTestId("setup-owner-refused-phone")]: 1 }, order(`state = 'details', registrant = '${JSON.stringify(OWNER)}'::jsonb, details_at = now(), terms_accepted_at = now(), held_because = 'contact.phone', held_at = now()`)),
  state("name with a refused email", "/setup/owner", { [byTestId("setup-owner-refused-email")]: 1, [byTestId("setup-owner-refused")]: 0 }, refusedAs("email")),
  state("name with an unnamed refusal", "/setup/owner", { [byTestId("setup-owner-refused-email")]: 0, [byTestId("setup-owner-refused")]: 1 }, refusedAs("unknown")),
  state("name being registered", "/setup/owner", { [byTestId("setup-progress")]: 1 }, order("held_because = null, held_at = null")),
  state("name not bought", "/app", { [byTestId("overview-site-lost")]: 1, [byTestId("overview-site-another")]: 1, [byTestId("shell-onboarding")]: 0, [byTestId("shell-top-publishing")]: 0, [byTestId("shell-publishing")]: 0 }, order("state = 'failed', failed_at = now(), failed_because = 'taken'")),
  state("other names to choose", "/app", { [`${CARD} input[type=radio]`]: 3, [`${CARD} p:has-text("can’t be undone")`]: 1, [byTestId("overview-site-another")]: 0 }, { press: listed }),
  state("another name saved", "/app", { [SAVED]: 1, [`${CARD} button`]: 2 }, { press: took("saved", SAVED) }),
  state("another name gone", "/app", { [FAILED]: 1, [`${CARD} input[type=radio]`]: 3 }, { press: took("failed", FAILED) }),
  state("too many names asked", "/app", { [FAILED]: 1, [byTestId("overview-site-another")]: 1 }, { press: took("limit", FAILED) }),
  state("everything back asked once more", "/app", { [`${CARD} dialog[open]`]: 1 }, { press: asksBack }),
  state("everything back on its way", "/app", { [ASKED]: 1, [`${CARD} dialog[open]`]: 0 }, { press: back(true, ASKED) }),
  state("everything back not asked", "/app", { [FAILED]: 1, [`${CARD} dialog[open]`]: 0 }, { press: back(false, FAILED) }),
  state("name paid back", "/app", { [byTestId("overview-site-back")]: 1 }, order("all_back_at = now()")),
  state("name registered", "/app", { [byTestId("overview-site-waiting")]: 1 }, order("state = 'registered', registered_at = now(), registrant = null, all_back_at = null")),
  state("name to confirm", "/app", { [byTestId("overview-name-open")]: 1, ['p:has-text("Two things will need you")']: 0 }, order(`confirm_email = '${OWNER.email}', ${TO_CONFIRM}`)),
  state("name switched off", "/app", { [byTestId("overview-name-offline")]: 1 }, order(SWITCHED_OFF)),
  state("homepage before its name", "/app/business", { [byTestId("business-homepage")]: 1, [byTestId("business-home-name")]: 0 }),
  state("homepage preview before its name", "/setup/preview", { [byTestId("preview-bar")]: 1, [byTestId("preview-put-live")]: 0 }),
  state("homepage preview", "/setup/preview", { h1: 1, "#offers": 1, "#asks": 1, "#reach-heading": 1, [byTestId("preview-put-live")]: 1 }, { before: () => void named() }),
  state("homepage ready and name to confirm", "/app", { [`${byTestId("overview-name-open")} + ${byTestId("overview-home-ready")}`]: 1 }, order(TO_CONFIRM)),
  state("homepage short of two things", "/setup/preview", { [byTestId("preview-put-live")]: 0 }, { before: () => void answered("'{}'::jsonb") }),
  state("homepage short of two things", "/app", { [byTestId("overview-home-needs")]: 1 }),
  state("homepage going live", "/app", { [byTestId("overview-home-going")]: 1 }, { before: () => void (answered(`'${JSON.stringify(ANSWERS)}'::jsonb`), put()) }),
  state("homepage named", "/app/settings/pages", { [byTestId("setting-destinations-change")]: 0 }),
  state("homepage live", "/", { h1: 1, "#offers": 1, "#asks": 1, "#reach-heading": 1 }, { before: () => void live(), host: domain }),
  state("homepage live", "/app/business", { [byTestId("business-homepage")]: 1, [byTestId("business-home-name")]: 1 }),
  state("setup once the homepage is live", "/setup", { [byTestId("setup-progress")]: 0, [byTestId("overview")]: 1, [byTestId("overview-site-waiting")]: 0 }, { press: setupAgain }),
  state("name to confirm with the homepage live", "/app", { [`${byTestId("overview-name-open")} + ${byTestId("overview-home-live")}`]: 1, [byTestId("overview-site-waiting")]: 0, [NO_NEEDS]: 0 }, order(TO_CONFIRM)),
  state("name switched off with the homepage live", "/app", { [byTestId("overview-name-offline")]: 1, [byTestId("overview-home-live")]: 0, [byTestId("overview-site-waiting")]: 0, [NO_NEEDS]: 0 }, order(SWITCHED_OFF)),
];
