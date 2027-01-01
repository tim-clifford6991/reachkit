// tests/mail/ops/incident-sends.test.ts — issue 330's alert, through the real seam (#759).
//
// `incident.test.ts` mocks `sendEmail`, so it passed while the seam refused
// every incident mail: each of its nine lines held the `TODO(copy)` marker,
// and `sendEmail` sends nothing that carries it. The owner was told nothing
// when a job died. Here the only double is the vendor's transport, so an
// unwritten line anywhere in the alert shows up as a mail that never left.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../env-fixture";

applyEnvFixture();

const { EVER, reportIncident, tellOnce } = await import("../../../src/lib/mail/ops");
const { readDay } = await import("@/lib/mail/ops/day");
const { sendOwnerDigest, tellOwner } = await import("@/lib/mail/ops/incident");
const { ownerAlias } = await import("@/lib/account/owner");
const { __setVendorTransportForTesting } = await import("../resend-stub");
type OpsIncident = import("../../../src/lib/mail/templates/ops").OpsIncident;

let requests: Record<string, unknown>[] = [];

beforeEach(() => {
  requests = [];
  __setVendorTransportForTesting(async (payload) => {
    requests.push(JSON.parse(payload) as Record<string, unknown>);
    return { status: 200, headers: {}, body: JSON.stringify({ id: "vendor-1" }) };
  });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  __setVendorTransportForTesting(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("#759 — the incident alert leaves, on every occasion", () => {
  it.each<OpsIncident>([
    { occasion: "job-failed", jobId: "scan/run", attempt: 0, errorName: "TypeError" },
    { occasion: "dead-lettered", jobId: "scan/run", errorName: "TypeError" },
    { occasion: "boot-refused", check: "jobs", errorName: "MissingJobsBindings" },
    { occasion: "job-stale", jobId: "account/maintenance", lastRunAt: "2026-09-16T11:00:00.000Z", intervalMinutes: 15 },
    { occasion: "no-draft-at-publish", domain: "reachkit.app", date: "2026-10-15", reason: "no_page:no_opportunity" },
    { occasion: "address-securing", host: "guides.example.com" },
    { occasion: "price-ending", domain: "example.com", cause: "not-ready", day: "2027-01-15", urls: ["https://example.com/a"] },
    { occasion: "price-ending", domain: "example.com", cause: "unread", day: "2027-01-11", urls: ["https://example.com/pricing"] },
    { occasion: "payment-dispute", disputeId: "dp_1", dueBy: "2027-01-04T23:59:59.000Z" },
    { occasion: "refund-by-hand", because: "second-payment", customerId: "cus_1", subscription: "cancelled" },
    { occasion: "refund-by-hand", because: "unmatched", customerId: "cus_1" },
    { occasion: "vendor-credit", vendor: "Anthropic" },
  ])("$occasion reaches the vendor, with no empty part", async (incident) => {
    await reportIncident(incident);

    expect(requests).toHaveLength(1);
    const mail = requests[0]!;
    for (const part of [mail.subject, mail.html, mail.text]) {
      expect(typeof part).toBe("string");
      expect(String(part).trim()).not.toBe("");
    }
  });
});

it("a database outage over hourly runs and many customers mails each owner address once a job", async () => {
  vi.stubGlobal("fetch", async () => { throw new TypeError("fetch failed"); });
  const keys = new Map<string, Set<string>>();
  __setVendorTransportForTesting(async (payload, key) => {
    const to = String((JSON.parse(payload) as { to: string[] }).to[0]);
    keys.set(to, (keys.get(to) ?? new Set()).add(key));
    return { status: 200, headers: {}, body: JSON.stringify({ id: "v" }) };
  });
  const recorded: boolean[] = [];
  for (let run = 0; run < 3; run++) {
    for (const site of ["cafe.example", "plumber.example", "bakery.example"]) {
      recorded.push(await tellOnce("address/securing", site, (event) => reportIncident({ occasion: "address-securing", host: site }, undefined, event), EVER));
      recorded.push(await tellOnce("page-not-stored", site, (event) => tellOwner("page-not-stored", [site], undefined, event)));
    }
  }
  expect(keys.size).toBeGreaterThan(0);
  for (const each of keys.values()) expect(each.size).toBe(2);
  expect(recorded.some(Boolean), "nothing is recorded as told").toBe(false);
});

// The owner's daily digest over a seeded day.
const DAY = "2026-12-27", ON = `${DAY}T10:00:00+00:00`, BEFORE = "2026-12-24T10:00:00+00:00", AFTER = "2026-12-28T01:00:00+00:00";
const user = (id: string, created_at: string, email = `${id}@example.org`) => ({ id, email, created_at, plan_status: "active", paid_through: "2099-01-01T00:00:00Z", cancelled_at: null, deleted_at: null, stripe_subscription_id: `sub_${id}`, stripe_customer_id: `cus_${id}` });
const site = (id: string, domain: string, is_test = false) => ({ id, user_id: id, domain, is_test, users: user(id, BEFORE) });
const lead = (id: string, domain: string, created_at: string, email = "a@example.org") => ({ id, email, domain, first_page_state: "sent", page_delivered_at: created_at, scans: { created_at, tier: "first_page", smoke: false } });
const cost = (day: string, site_id: string, vendor: string, estimated_cents: string) => ({ day, site_id, segment: null, vendor, activity: "draft", estimated_cents });
const event = (id: number, read: string, code: string, at = ON) => ({ id, at, site_id: null, kind: "owner-digest", read, code });
const visit = (site_id: string, engine: string, hits: number, day = DAY) => ({ publication_id: site_id, day, site_id, engine, kind: "referral", hits });
const written = [{ from: "generating", to: "in_review", at: ON }];

const SEEDED: Record<string, object[]> = {
  users: [user("bakery", ON), user("plumber", BEFORE), user("own", ON, "owner@example.com"), user("test", ON, ownerAlias("shop.example"))],
  sites: [site("bakery", "bakery.example"), site("plumber", "plumber.example"), site("own", "own.example"), site("test", "shop.example", true)],
  leads: [lead("1", "cafe.example", ON), lead("2", "florist.example", BEFORE), lead("3", "rk-0123456789abcdef.test", ON), lead("4", "late.example", AFTER), lead("5", "x.example", ON, "owner@example.com")],
  cost_site_day: [cost(DAY, "bakery", "anthropic", "100.5"), cost(DAY, "own", "dataforseo", "20"), cost("2026-12-21", "plumber", "anthropic", "70")],
  ops_events: [event(1, "cancelled", "cus_plumber"), event(2, "cancelled", "cus_plumber"), event(3, "cancelled", "cus_bakery", AFTER)],
  drafts: [{ id: "d1", site_id: "bakery", scheduled_for: DAY, transitions: written, told: null, correction: null }, { id: "d2", site_id: "own", scheduled_for: DAY, transitions: written, told: null, correction: null }],
  publication_reads: [visit("own", "google", 3), visit("bakery", "chatgpt", 2), visit("bakery", "chatgpt", 7, "2026-12-22"), visit("test", "google", 9)],
  draft_days: [{ site_id: "plumber", publish_date: DAY, outcome: "failed", reason: "cut_off", decided_at: ON }, { site_id: "bakery", publish_date: DAY, outcome: "no_page", reason: "waiting_for_address", decided_at: ON }],
};

/** The stored rows by table; `down` answers with an error. */
function database(tables: Record<string, object[]>, down?: string): void {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input)), table = url.pathname.split("/").at(-1)!;
    const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (table === down) return answer({ message: "down" }, 400);
    if (table === "job_error_mails") return answer([{ job_id: "owner-digest" }]);
    if (init?.method === "POST") return new Response(null, { status: 201 });
    const asked = ["kind", "read"].map((column) => [column, url.searchParams.get(column)?.replace("eq.", "")] as const);
    return answer((tables[table] ?? []).filter((row) => table !== "ops_events" || asked.every(([column, value]) => value === undefined || (row as Record<string, unknown>)[column] === value)));
  });
}

it("the owner's day counts one UTC day of stored rows, is sent when quiet, and says what it could not read", async () => {
  database(SEEDED);
  const day = await readDay(DAY);
  expect(day).toMatchObject({
    leads: { figure: { day: 1, usual: 1 / 7 }, who: [{ domain: "cafe.example", got: "page" }] },
    users: { day: 1, usual: 1 / 7 },
    customers: { who: ["bakery.example"] },
    // Told twice, one customer; the one told after midnight is the next day's.
    cancelled: { figure: { day: 1, usual: 0 }, who: ["plumber.example"] },
    paying: { count: 2 },
    // Our own site's spend stays in the total, by name.
    spend: { total: { day: 120.5, usual: 10 }, vendors: [["anthropic", { day: 100.5, usual: 10 }], ["dataforseo", { day: 20, usual: 0 }]], ours: [["own.example", 20]] },
    // Our own site's work stands apart, by name; its visits count, a test site's do not.
    work: { written: { day: 1 }, failed: { day: 1 } },
    own: [{ domain: "own.example", work: { written: { day: 1 }, failed: { day: 0 } } }],
    visits: { all: { day: 5 }, google: { day: 3 }, ai: { day: 2, usual: 1 } },
  });

  const send = () => sendOwnerDigest("2026-12-28", new Date("2026-12-28T07:10:00Z"), async () => null);
  database({});
  await expect(send()).resolves.toBe(true);
  database(SEEDED, "cost_site_day");
  expect(await readDay(DAY)).toMatchObject({ spend: null, leads: { figure: { day: 1 } } });
  await expect(send()).resolves.toBe(true);
  // A row from a day whose digest never went out is still listed; the day's own is named by its figure.
  database({ ...SEEDED, ops_events: [event(1, "cancelled", "cus_plumber"), event(2, "cancelled", "cus_older", "2026-12-26T10:00:00+00:00")] });
  await expect(send()).resolves.toBe(true);
  expect(requests).toHaveLength(3);
  expect(["cus_older", "cus_plumber"].map((id) => String(requests[2]!.text).includes(id))).toEqual([true, false]);
});
