// The screens of a business whose homepage we keep, from setup to the live page, swept in order by `live-account.test.ts`.
import type { Page } from "playwright";
import { getHomepageAccountCookie } from "./browser";
import { sql } from "./seed";
import { HOMEPAGE_ACCOUNT } from "./seed-homepage";

const byTestId = (id: string): string => `[data-testid="${id}"]`;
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
const named = (): unknown =>
  sql(
    `update sites set domain = '${domain}', market = '{"homepage":{"kind":"shop","colour":"#8a4b2a"}}'::jsonb where id = '${siteId}'; ` +
      `insert into destinations (site_id, kind, health, hostname, hostname_state) values ('${siteId}', 'hosted', 'expired', '${domain}', 'pending_dns');`
  );
const live = (): unknown =>
  sql(
    `update sites set market = '{"homepage":{"kind":"shop","colour":"#8a4b2a","approved":true}}'::jsonb where id = '${siteId}'; ` +
      `update destinations set health = 'ok', hostname_state = 'live' where site_id = '${siteId}';`
  );

const state = (name: string, path: string, draws: Readonly<Record<string, number>>, more: { before?: () => void; host?: string } = {}) => ({ name, path, cookie: getHomepageAccountCookie, draws, open: narrow(`${path} ${name}`.replace(/[^a-z]+/g, "-").replace(/^-/, "")), ...more });

export const HOMEPAGE_STATES = [
  state("homepage setup", "/setup", { [byTestId("setup-business")]: 1, [byTestId("setup-onwards")]: 1 }),
  state("homepage before its name", "/app", { [byTestId("overview-site-waiting")]: 1, [byTestId("overview-connect")]: 0, [byTestId("shell-domain")]: 0 }, { before: () => void saved() }),
  state("homepage before its name", "/app/business", { [byTestId("business-homepage")]: 1, [byTestId("business-home-name")]: 0 }),
  state("homepage preview", "/setup/preview", { h1: 1, "#offers": 1, "#asks": 1, "#reach-heading": 1 }, { before: () => void named() }),
  state("homepage named", "/app/settings/pages", { [byTestId("setting-destinations-change")]: 0 }),
  state("homepage live", "/", { h1: 1, "#offers": 1, "#asks": 1, "#reach-heading": 1 }, { before: () => void live(), host: domain }),
  state("homepage live", "/app/business", { [byTestId("business-homepage")]: 1, [byTestId("business-home-name")]: 1 }),
];
