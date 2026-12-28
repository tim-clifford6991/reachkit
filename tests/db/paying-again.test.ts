// A customer who has an account pays again on a public page, on the real schema with the app's own code: only Stripe,
// the mail vendor and Supabase Auth are stood in for. Money moves here, so each case ends on what Stripe still runs.
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { sendCalls, sendMock } from "../account/send-mock";
import { applyEnvFixture } from "../mail/env-fixture";
import { acceptanceFor, writeEvidence } from "../ui/layout/seed-rows";
import { applyMigrations, loopbackFetch, psql, psqlRows, resetSchema, REST_URL, SERVICE_ROLE_KEY } from "./substrate";

applyEnvFixture();
// A deletion walks every page and mail of the account.
vi.setConfig({ testTimeout: 30_000 });
process.env.SUPABASE_URL = REST_URL;
process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE_ROLE_KEY;

vi.mock("@/lib/mail/send", () => sendMock());
vi.mock("next/headers", async () => (await import("../journeys/harness")).nextHeaders(new Map()));
vi.mock("next/cache", async () => (await import("../journeys/harness")).nextCache());

const { provisionFromPayment } = await import("@/lib/account/provisioning/provision");
const { paymentsWithoutAccounts } = await import("@/lib/account/provisioning/due-work");
const { onSubscriptionEvent } = await import("@/lib/account/billing");
const { deleteAccount } = await import("@/lib/account/lifecycle");
const { sendGoodbye } = await import("@/lib/account/lifecycle/goodbye");
const { newStripeDouble, stripeDouble, subscriptionDouble } = await import("../account/stripe-double");
const { addAuthUser, fakeIdentityAuth, newFakeAuth } = await import("../account/identity/fake-auth");
const { setIdentityAuth, setStripe } = await import("../stores");

const DAY = 86_400_000;
const inDays = (days: number): Date => new Date(Date.now() + days * DAY);
const run = (sql: string): void => void psql(["-v", "ON_ERROR_STOP=1", "-c", sql]);
const one = (sql: string): string => psqlRows(sql)[0]![0]!;
const auth = newFakeAuth();
let vendor = newStripeDouble();

/** A completed Checkout from a price page: Stripe makes a customer of its own for each. */
function pays(id: string, email: string): void {
  const [customer, subscription] = [`cus_${id}`, `sub_${id}`];
  vendor.sessions.set(`cs_live_${id}`, { id: `cs_live_${id}`, status: "complete", customer, subscription, livemode: true, created: Math.floor(Date.now() / 1000) - 3600, customer_details: { email }, metadata: { originKind: "pricing" } });
  vendor.subscriptions.set(subscription, subscriptionDouble({ id: subscription, customer, periodEnd: inDays(30) }));
}

/** A paying customer with one live page, and one they took down themselves. */
async function customer(name: string): Promise<{ email: string; userId: string; siteId: string; page: string; stopped: string }> {
  const email = `owner@${name}.example`;
  pays(name, email);
  const { userId, siteId } = await provisionFromPayment(`cs_live_${name}`);
  const scan = one(`insert into scans (site_id, domain, tier, status) values ('${siteId}', '${name}.example', 'deep', 'done') returning id;`);
  const page = (i: number, down: boolean): string => {
    const topic = one(`insert into opportunities (site_id, scan_id, type, family, target_query, target_ref, proposed_slug, fit_band, effort, evidence, acceptance, status) values ('${siteId}', '${scan}', 'answer_page', 'write', 'search ${i}', 'ref-${i}', 'slug-${i}', 'winnable', 0.2, '${writeEvidence(i)}'::jsonb, '${acceptanceFor(i)}'::jsonb, 'done') returning id;`);
    const moves = down ? `[{"from":"published","to":"unpublished","actor":{"kind":"customer","userId":"${userId}"},"reason":"take_down","at":"${new Date().toISOString()}"}]` : "[]";
    const draft = one(`insert into drafts (opportunity_id, site_id, state, title, body_md, hard_rules_passed, claim_check, transitions, scheduled_for) values ('${topic}', '${siteId}', '${down ? "unpublished" : "published"}', 'Page ${i}', 'Text.', true, '{"state":"passed","at":"2026-12-01T00:00:00.000Z","listHash":"checked"}'::jsonb, '${moves}'::jsonb, current_date - ${i}) returning id;`);
    run(`insert into publications (draft_id, site_id, destination, live_url, published_at, unpublished_at, unpublish_outcome, delivery_state) values ('${draft}', '${siteId}', 'hosted', 'https://content.${name}.example/slug-${i}', now() - interval '3 days', ${down ? "now(), 'removed'" : "null, null"}, 'delivered');`);
    return draft;
  };
  const made = { email, userId: userId!, siteId: siteId!, page: page(1, false), stopped: page(2, true) };
  sendCalls.length = 0;
  return made;
}

const account = (userId: string): string[] => psqlRows(`select stripe_subscription_id, stripe_customer_id, plan_status, cancelled_at is null, deleted_at is null and purge_due_at is null, paid_through > now() + interval '29 days' from users where id = '${userId}';`)[0]!;
const back = (id: string): string[] => [`sub_${id}`, `cus_${id}`, "active", "t", "t", "t"];
const live = (draftId: string): string[] => psqlRows(`select d.state, p.unpublished_at is null from drafts d join publications p on p.draft_id = d.id where d.id = '${draftId}';`)[0]!;
/** Every subscription Stripe would charge for again. */
const running = (...ids: string[]): string[] => ids.map((id) => `sub_${id}`).filter((id) => vendor.subscriptions.get(id)!.status !== "canceled");
const mails = () => sendCalls.map((mail) => [mail.kind, mail.subject]);
const says = (key: string): boolean => JSON.stringify(sendCalls).includes(`"${key}"`);
/** The webhook, the page Stripe returns to, and a redelivery: all of one payment. */
async function delivered(id: string): Promise<void> {
  const both = await Promise.all([provisionFromPayment(`cs_live_${id}`), provisionFromPayment(`cs_live_${id}`)]);
  if (both.some((each) => each.retry === true)) expect((await provisionFromPayment(`cs_live_${id}`)).retry).toBe(false);
  await provisionFromPayment(`cs_live_${id}`);
  vendor.listed = [vendor.sessions.get(`cs_live_${id}`)!].map((session) => ({ ...session, subscription: vendor.subscriptions.get(`sub_${id}`) }));
  // The 30-minute check finds nothing left to do.
  expect(await paymentsWithoutAccounts(inDays(1))).toEqual([]);
}

beforeAll(async () => {
  resetSchema();
  applyMigrations();
  for (const [table] of psqlRows("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not has_table_privilege('service_role', oid, 'delete');")) run(`grant select, delete on ${table} to service_role;`);
  run("notify pgrst, 'reload schema';");
  vi.stubGlobal("fetch", loopbackFetch);
  const { dbAdmin } = await import("@/lib/db");
  await vi.waitFor(async () => expect((await dbAdmin().from("sites").select("id")).error).toBeNull(), { timeout: 10_000, interval: 250 });
  setIdentityAuth({ ...fakeIdentityAuth(auth), ensureUser: async (email) => ({ ok: true, userId: (auth.users.find((user) => user.email === email.toLowerCase()) ?? addAuthUser(auth, { id: crypto.randomUUID(), email })).id }) });
}, 60_000);

beforeEach(() => {
  vendor = newStripeDouble();
  setStripe(stripeDouble(vendor));
});

it("an ended account is back on the new subscription, with its pages staying up, told once", async () => {
  const bakery = await customer("bakery");
  await vendorEnds("sub_bakery");
  run(`update users set plan_status = 'canceled', paid_through = now() - interval '10 days', cancelled_at = now() - interval '40 days' where id = '${bakery.userId}'; update sites set hosted_serving_ends_at = now() + interval '20 days', hosting_end_notice_at = now() where id = '${bakery.siteId}';`);
  pays("bakery2", "Owner@Bakery.example");
  await delivered("bakery2");
  expect({ account: account(bakery.userId), running: running("bakery", "bakery2"), accounts: one("select count(*) from users where email ilike '%bakery%';"), countdown: psqlRows(`select hosted_serving_ends_at is null and hosting_end_notice_at is null from sites where id = '${bakery.siteId}';`), page: live(bakery.page) }).toEqual({ account: back("bakery2"), running: ["sub_bakery2"], accounts: "1", countdown: [["t"]], page: ["published", "t"] });
  expect({ mails: mails(), pages: says("mail.cameBack.pages"), paused: says("mail.cameBack.paused") }).toEqual({ mails: [["magic-link", "mail.cameBack.subject"]], pages: true, paused: false });
});

it("an account whose card failed ends on one running, paid subscription, and the old one asks for nothing more", async () => {
  const plumber = await customer("plumber");
  vendor.subscriptions.set("sub_plumber", { ...vendor.subscriptions.get("sub_plumber"), status: "past_due" });
  vendor.openInvoices.set("sub_plumber", ["in_failed"]);
  run(`update users set plan_status = 'past_due', paid_through = now() - interval '2 days' where id = '${plumber.userId}';`);
  pays("plumber2", plumber.email);
  // Stripe not answering changes nothing, and the next delivery finishes it.
  vendor.cancelError = new Error("down");
  expect([(await provisionFromPayment("cs_live_plumber2")).retry, account(plumber.userId)[0], running("plumber2"), sendCalls.length]).toEqual([true, "sub_plumber", ["sub_plumber2"], 0]);
  vendor.cancelError = null;
  await delivered("plumber2");
  await onSubscriptionEvent({ id: "evt_late", type: "customer.subscription.deleted", livemode: true, data: { object: vendor.subscriptions.get("sub_plumber") } } as never);
  expect({ account: account(plumber.userId), running: running("plumber", "plumber2"), open: vendor.openInvoices.get("sub_plumber"), mails: mails() }).toEqual({ account: back("plumber2"), running: ["sub_plumber2"], open: [], mails: [["magic-link", "mail.cameBack.subject"]] });
});

it("an account deleted less than 30 days ago is back with the pages the deletion took down; one due to be erased is not", async () => {
  const software = await customer("software");
  await deleteAccount({ siteId: software.siteId, now: inDays(-20) });
  expect([account(software.userId)[4], live(software.page)]).toEqual(["f", ["unpublished", "f"]]);
  sendCalls.length = 0;
  pays("software2", software.email);
  await delivered("software2");
  expect({ account: account(software.userId), running: running("software", "software2"), page: live(software.page), stopped: live(software.stopped), publishing: one(`select publishing_enabled from sites where id = '${software.siteId}';`) }).toEqual({ account: back("software2"), running: ["sub_software2"], page: ["published", "t"], stopped: ["unpublished", "f"], publishing: "f" });
  // A Goodbye still waiting to be sent is no longer true.
  expect([await sendGoodbye(software.userId, { stillLive: 0, erasedBy: "" }), mails(), says("mail.cameBack.paused"), says("mail.cameBack.dns")]).toEqual([null, [["magic-link", "mail.cameBack.subject"]], true, true]);

  const cafe = await customer("cafe");
  await deleteAccount({ siteId: cafe.siteId, now: inDays(-31) });
  pays("cafe2", cafe.email);
  sendCalls.length = 0;
  expect([(await provisionFromPayment("cs_live_cafe2")).retry, account(cafe.userId)[4], running("cafe2"), sendCalls.length]).toEqual([true, "f", ["sub_cafe2"], 0]);
});

it("a customer whose subscription is running is told so, once, and the owner at once, each once; two payments at once leave one", async () => {
  const florist = await customer("florist");
  pays("florist2", florist.email);
  await delivered("florist2");
  expect({ account: account(florist.userId), running: running("florist", "florist2"), mails: mails(), ends: says("mail.account.second_purchase.ends_on") }).toEqual({ account: back("florist"), running: ["sub_florist"], mails: [["account", "mail.account.second_purchase.subject"], ["ops", "mail.ops.incident.subject.refund-by-hand"]], ends: false });

  // Cancelled, and still running until its day: the mail names it.
  run(`update users set cancelled_at = now() where id = '${florist.userId}';`);
  sendCalls.length = 0;
  pays("florist3", florist.email);
  await delivered("florist3");
  expect([running("florist", "florist3"), says("mail.account.second_purchase.ends_on")]).toEqual([["sub_florist"], true]);

  await vendorEnds("sub_florist");
  run(`update users set plan_status = 'canceled', paid_through = now() - interval '1 day' where id = '${florist.userId}';`);
  pays("florist4", florist.email);
  pays("florist5", florist.email);
  await Promise.all([provisionFromPayment("cs_live_florist4"), provisionFromPayment("cs_live_florist5")]);
  for (const id of ["florist4", "florist5"]) await provisionFromPayment(`cs_live_${id}`);
  const [held] = account(florist.userId);
  expect(running("florist", "florist2", "florist3", "florist4", "florist5")).toEqual([held]);
});

async function vendorEnds(id: string): Promise<void> {
  vendor.subscriptions.set(id, { ...vendor.subscriptions.get(id), status: "canceled" });
}
