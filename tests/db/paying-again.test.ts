// A customer who has an account pays again on a public page, on the real schema with the app's own code: only Stripe,
// the mail vendor and Supabase Auth are stood in for. Money moves here, so each case ends on what Stripe still runs.
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { sendCalls, sendMock } from "../account/send-mock";
import { applyEnvFixture } from "../mail/env-fixture";
import { acceptanceFor, writeEvidence } from "../ui/layout/seed-rows";
import { applyMigrations, loopbackFetch, psql, psqlRows, resetSchema, REST_URL, SERVICE_ROLE_KEY, reloadRestSchema } from "./substrate";

applyEnvFixture();
process.env.SUPABASE_URL = REST_URL;
process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE_ROLE_KEY;

vi.mock("@/lib/mail/send", () => sendMock());
// Every name a case saves has an address.
vi.mock("@/lib/egress", async (original) => ({ ...(await original<object>()), resolvesInDns: async () => true, publicRecordOf: async () => ({ kind: "none" }) }));
vi.mock("next/headers", async () => (await import("../journeys/harness")).nextHeaders(new Map()));
vi.mock("next/cache", async () => (await import("../journeys/harness")).nextCache());

const { provisionFromPayment } = await import("@/lib/account/provisioning/provision");
const { paymentsWithoutAccounts } = await import("@/lib/account/provisioning/due-work");
const { onSubscriptionEvent, servingStateOf } = await import("@/lib/account/billing");
const { hostedAnswerRow } = await import("@/lib/publish/destinations/hosted");
const { accountStore } = await import("@/lib/account/store");
const { deleteAccount } = await import("@/lib/account/lifecycle");
const { lifecycleStore } = await import("@/lib/account/lifecycle/store");
const { newStripeDouble, stripeDouble, subscriptionDouble } = await import("../account/stripe-double");
const { addAuthUser, fakeIdentityAuth, newFakeAuth } = await import("../account/identity/fake-auth");
const { setAccountStore, setIdentityAuth, setLifecycleStore, setStripe } = await import("../stores");

const DAY = 86_400_000;
const inDays = (days: number): Date => new Date(Date.now() + days * DAY);
const run = (sql: string): void => void psql(["-v", "ON_ERROR_STOP=1", "-c", sql]);
const one = (sql: string): string => psqlRows(sql)[0]![0]!;
const auth = newFakeAuth();
let vendor = newStripeDouble();

/** A completed Checkout from a price page: Stripe makes a customer of its own for each. */
function pays(id: string, email: string, scanId?: string): void {
  const [customer, subscription] = [`cus_${id}`, `sub_${id}`];
  vendor.sessions.set(`cs_live_${id}`, { id: `cs_live_${id}`, status: "complete", customer, subscription, livemode: true, created: Math.floor(Date.now() / 1000) - 3600, customer_details: { email }, metadata: scanId === undefined ? { originKind: "pricing" } : { originKind: "report", scanId } });
  vendor.subscriptions.set(subscription, subscriptionDouble({ id: subscription, customer, periodEnd: inDays(30) }));
}

/** A paying customer with one live page. */
async function customer(name: string): Promise<{ email: string; userId: string; siteId: string; page: string }> {
  const email = `owner@${name}.example`;
  pays(name, email);
  let paid = await provisionFromPayment(`cs_live_${name}`);
  // Stripe delivers again when asked to.
  if (paid.retry === true) paid = await provisionFromPayment(`cs_live_${name}`);
  const { userId, siteId } = paid;
  const scan = one(`insert into scans (site_id, domain, tier, status) values ('${siteId}', '${name}.example', 'deep', 'done') returning id;`);
  const topic = one(`insert into opportunities (site_id, scan_id, type, family, target_query, target_ref, proposed_slug, fit_band, effort, evidence, acceptance, status) values ('${siteId}', '${scan}', 'answer_page', 'write', 'a search', 'ref', 'slug', 'winnable', 0.2, '${writeEvidence(1)}'::jsonb, '${acceptanceFor(1)}'::jsonb, 'done') returning id;`);
  const page = one(`insert into drafts (opportunity_id, site_id, state, title, body_md, hard_rules_passed, claim_check, scheduled_for) values ('${topic}', '${siteId}', 'published', 'A page', 'Text.', true, '{"state":"passed","at":"2026-12-01T00:00:00.000Z","listHash":"checked"}'::jsonb, current_date) returning id;`);
  run(`insert into publications (draft_id, site_id, destination, live_url, published_at, delivery_state) values ('${page}', '${siteId}', 'hosted', 'https://content.${name}.example/slug', now() - interval '3 days', 'delivered');`);
  sendCalls.length = 0;
  return { email, userId: userId!, siteId: siteId!, page };
}

const account = (userId: string): string[] => psqlRows(`select stripe_subscription_id, stripe_customer_id, plan_status, cancelled_at is null, deleted_at is null and purge_due_at is null, paid_through > now() + interval '29 days' from users where id = '${userId}';`)[0]!;
const back = (id: string): string[] => [`sub_${id}`, `cus_${id}`, "active", "t", "t", "t"];
const live = (draftId: string): string[] => psqlRows(`select d.state, p.unpublished_at is null from drafts d join publications p on p.draft_id = d.id where d.id = '${draftId}';`)[0]!;
/** Every subscription Stripe would charge for again. */
const running = (...ids: string[]): string[] => ids.map((id) => `sub_${id}`).filter((id) => vendor.subscriptions.get(id)!.status !== "canceled");
// Sorted: deliveries at once may send in either order.
const mails = () => sendCalls.map((mail) => [mail.kind, mail.subject]).sort((a, b) => a.join().localeCompare(b.join()));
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
  reloadRestSchema();
  vi.stubGlobal("fetch", loopbackFetch);
  setIdentityAuth({ ...fakeIdentityAuth(auth), ensureUser: async (email) => ({ ok: true, userId: (auth.users.find((user) => user.email === email.toLowerCase()) ?? addAuthUser(auth, { id: crypto.randomUUID(), email })).id }) });
}, 60_000);

beforeEach(() => {
  vendor = newStripeDouble();
  setStripe(stripeDouble(vendor));
});

it("an ended account is back on the new subscription, its pages served again after day 30, told once", async () => {
  const bakery = await customer("bakery");
  await vendorEnds("sub_bakery");
  run(`update users set plan_status = 'canceled', paid_through = now() - interval '40 days', cancelled_at = now() - interval '70 days' where id = '${bakery.userId}'; update sites set domain = 'bakery.example', hosted_serving_ends_at = now() - interval '10 days', hosting_end_notice_at = now() where id = '${bakery.siteId}'; insert into destinations (site_id, kind, health, hostname, hostname_state) values ('${bakery.siteId}', 'hosted', 'ok', 'content.bakery.example', 'live');`);
  /** What a visitor's request for the old page is answered from. */
  const asked = async () => ((row) => [servingStateOf(row!.serving, new Date()).serve, row!.addressAt("slug").state])(await hostedAnswerRow("content.bakery.example"));
  expect(await asked()).toEqual([false, "live"]);
  pays("bakery2", "Owner@Bakery.example");
  await delivered("bakery2");
  expect({ account: account(bakery.userId), running: running("bakery", "bakery2"), accounts: one("select count(*) from users where email ilike '%bakery%';"), countdown: psqlRows(`select hosted_serving_ends_at is null and hosting_end_notice_at is null from sites where id = '${bakery.siteId}';`), page: live(bakery.page) }).toEqual({ account: back("bakery2"), running: ["sub_bakery2"], accounts: "1", countdown: [["t"]], page: ["published", "t"] });
  expect(await asked()).toEqual([true, "live"]);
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

it("the first checkout, delivered again after a customer came back, changes nothing", async () => {
  const software = await customer("software");
  await vendorEnds("sub_software");
  run(`update users set plan_status = 'canceled', paid_through = now() - interval '2 days', cancelled_at = now() where id = '${software.userId}';`);
  pays("software2", software.email);
  await delivered("software2");
  await delivered("software");
  expect({ account: account(software.userId), running: running("software", "software2"), mails: mails().length }).toEqual({ account: back("software2"), running: ["sub_software2"], mails: 1 });
});

it("a payment never undoes a deletion; one landing while the account is deleted leaves it for the next press", async () => {
  const cafe = await customer("cafe");
  pays("cafe2", cafe.email);
  const store = lifecycleStore();
  // Paid once the plan is ended and the pages are down, just before the account is marked deleted.
  setLifecycleStore({ ...store, stampTombstone: async (...a) => (await provisionFromPayment("cs_live_cafe2"), store.stampTombstone(...a)) });
  expect([await deleteAccount({ siteId: cafe.siteId }), account(cafe.userId)]).toEqual([{ ok: false, reason: "subscription" }, back("cafe2")]);
  setLifecycleStore(null);
  expect([(await deleteAccount({ siteId: cafe.siteId })).ok, running("cafe", "cafe2"), account(cafe.userId)[4]]).toEqual([true, [], "f"]);

  sendCalls.length = 0;
  pays("cafe3", cafe.email);
  await delivered("cafe3");
  expect({ running: running("cafe", "cafe2", "cafe3"), deleted: account(cafe.userId)[4], page: live(cafe.page), mails: mails() }).toEqual({ running: [], deleted: "f", page: ["unpublished", "f"], mails: [["account", "mail.account.closed_payment.subject"], ["ops", "mail.ops.incident.subject.refund-by-hand"]] });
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

/** The website each account's site holds, the accounts named by their address: spelled out where it holds none, since an empty line reads as no row. */
const websites = (...names: string[]): (string | null)[] => names.map((name) => one(`select coalesce(s.domain, 'none') from sites s join users u on u.id = s.user_id where u.email = 'owner@${name}.example';`)).map((held) => (held === "none" ? null : held));
const toldShared = (): number => sendCalls.filter((mail) => JSON.stringify(mail.blocks).includes("refund-by-hand.shared-website")).length;

it("two payments at once for one website leave it one customer; the other account runs without it, and the owner is told once", async () => {
  sendCalls.length = 0;
  const scan = one("insert into scans (domain, tier, status) values ('salon.example', 'free', 'done') returning id;");
  for (const name of ["salon", "salonb"]) pays(name, `owner@${name}.example`, scan);
  await Promise.all(["salon", "salonb"].map((name) => provisionFromPayment(`cs_live_${name}`)));
  for (const name of ["salon", "salonb"]) await delivered(name);
  expect({ websites: websites("salon", "salonb").sort(), running: running("salon", "salonb"), told: toldShared() }).toEqual({ websites: [null, "salon.example"].sort(), running: ["sub_salon", "sub_salonb"], told: 1 });

  // Setup opens on the refusal for the one left without it, and for nobody else.
  const { websiteHeldByAnother } = await import("@/lib/account/website");
  pays("barber", "owner@barber.example");
  await provisionFromPayment("cs_live_barber");
  const opensOn = (name: string) => websiteHeldByAnother({ userId: one(`select id from users where email = 'owner@${name}.example';`), domain: websites(name)[0] ?? "" });
  const [kept, left] = websites("salon")[0] === null ? ["salonb", "salon"] : ["salon", "salonb"];
  expect([await opensOn(left!), await opensOn(kept!), await opensOn("barber")]).toEqual(["salon.example", null, null]);
});

it("two buyers naming one website at setup at once leave it one customer; a later one is refused, and an ended account blocks no one", async () => {
  const { completeSetup } = await import("@/app/(account)/setup/submit");
  const { liveSetupStore } = await import("@/app/(account)/setup/_setup/store");
  const buyers: Record<string, string> = {};
  for (const name of ["garage", "garageb", "garagec"]) {
    pays(name, `owner@${name}.example`);
    buyers[name] = (await provisionFromPayment(`cs_live_${name}`)).userId!;
  }
  sendCalls.length = 0;
  // The name server and the job queue alone are stood in for.
  const store = { ...liveSetupStore(), resolvesInDns: async () => true, enqueueDeepPass: async () => undefined, enqueueFirstDraft: async () => undefined, sendOnboardingMails: async () => undefined };
  const names = (name: string, domain: string) => completeSetup(store, { userId: buyers[name]!, submission: { domain, timezone: "Europe/Berlin" } });
  const both = await Promise.all([names("garage", "garage-one.com"), names("garageb", "garage-one.com")]);
  expect(both.map((each) => (each.ok ? "set up" : each.refused)).sort()).toEqual(["set up", "website_held"]);
  expect([websites("garage", "garageb").filter((held) => held !== null).length, toldShared()]).toEqual([1, 1]);

  const [first, second] = both[0]!.ok ? ["garage", "garageb"] : ["garageb", "garage"];
  expect(await names("garagec", "garage-one.com")).toEqual({ ok: false, refused: "website_held" });
  expect([websites(second!, "garagec"), toldShared(), running(...Object.keys(buyers)).length]).toEqual([[null, null], 2, 3]);
  expect(await names(second!, "garage-two.com")).toMatchObject({ ok: true });

  run(`update users set plan_status = 'canceled', paid_through = now() - interval '1 day', cancelled_at = now() where id = '${buyers[first!]}';`);
  expect(await names("garagec", "garage-one.com")).toMatchObject({ ok: true });
});

it("a website that has another customer is refused in Settings, also when two save it at once, and an ended account blocks no one", async () => {
  const { saveDomain } = await import("@/lib/market/changes");
  const [tiler, other] = [await customer("tilera"), await customer("tilerb")];
  const save = (site: { siteId: string }, domain: string) => saveDomain({ siteId: site.siteId, domain });
  for (const [site, name] of [[tiler, "tiler-one.com"], [other, "tiler-two.com"]] as const) run(`update sites set domain = '${name}', category = 'tiling', country = 'DE', language = 'de', competitors = '["rival.com"]', market = '{"categoryOverridden": false}' where id = '${site.siteId}'; insert into destinations (site_id, kind, health, hostname, hostname_state) values ('${site.siteId}', 'hosted', 'expired', 'content.${name}', 'pending_dns');`);
  const stored = (site = other) => psqlRows(`select s.domain, coalesce(s.category, 'none'), coalesce(s.country, 'none'), s.competitors, s.market, d.hostname from sites s join destinations d on d.site_id = s.id where s.id = '${site.siteId}';`);
  const [before, beforeTiler] = [stored(), stored(tiler)];
  expect(await save(other, "tiler-one.com")).toEqual({ ok: false, because: "held" });
  expect(stored()).toEqual(before);

  const both = await Promise.all([save(tiler, "tiler-three.com"), save(other, "tiler-three.com")]);
  expect(both.map((each) => (each.ok ? "saved" : each.because)).sort()).toEqual(["held", "saved"]);
  const [first, second] = both[0]!.ok ? [tiler, other] : [other, tiler];
  expect(stored(first)[0]!.slice(0, 4)).toEqual(["tiler-three.com", "none", "none", "[]"]);
  expect(stored(second)).toEqual(second === other ? before : beforeTiler);

  run(`update users set plan_status = 'canceled', paid_through = now() - interval '1 day', cancelled_at = now() where id = '${first.userId}';`);
  expect(await save(second, "tiler-three.com")).toMatchObject({ ok: true });
});

it("a refused website goes back without undoing a newer save, and one that can't go back is told to the owner", async () => {
  const { saveCategory, saveDomain } = await import("@/lib/market/changes");
  const { siteId } = await customer("roofer");
  run(`update sites set domain = 'roofer.example', category = 'roofing' where id = '${siteId}';`);
  const store = accountStore();
  /** Free at the first look, another's at the second, with `meanwhile` landing between the two. */
  const refused = async (meanwhile: () => unknown) => {
    let looks = 0;
    setAccountStore({ ...store, domainHeld: async () => ((looks += 1) === 1 ? { ok: true, by: [] } : (await meanwhile(), { ok: true, by: ["0"] })) });
    expect(await saveDomain({ siteId, domain: "roofer-new.com" }).finally(() => setAccountStore(null))).toEqual({ ok: false, because: "held" });
    return psqlRows(`select domain, category from sites where id = '${siteId}';`)[0];
  };
  expect(await refused(() => saveCategory({ siteId, category: "guttering" }))).toEqual(["roofer.example", "guttering"]);
  expect(await refused(() => run(`update sites set domain = 'roofer-newer.com' where id = '${siteId}';`))).toEqual(["roofer-newer.com", "guttering"]);
  expect(toldShared()).toBe(0);
  const down = (input: RequestInfo | URL, init?: RequestInit) => (init?.method === "PATCH" ? Promise.resolve(new Response('{"message":"down"}', { status: 500 })) : loopbackFetch(input, init));
  await refused(() => vi.stubGlobal("fetch", down)).finally(() => vi.stubGlobal("fetch", loopbackFetch));
  expect(toldShared()).toBe(1);
});

async function vendorEnds(id: string): Promise<void> {
  vendor.subscriptions.set(id, { ...vendor.subscriptions.get(id), status: "canceled" });
}
