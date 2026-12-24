// tests/account/lifecycle/purge.test.ts — REQ-079 c7
//
// "when 30 days have passed, then the account and the sign-in address it was
// reached at, the site, its pages, drafts, measurements, destination
// credentials and every copy ReachKit holds of the customer's own page
// content — including the passages copied from their live pages and kept as
// a draft's grounding evidence … whose retention ends here — are no longer
// present in ReachKit's stored data at all."
//
// One case per class the criterion names, plus the two properties that make
// the purge safe to run on a schedule: it is idempotent, and a row it cannot
// remove raises rather than reporting success.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../../mail/env-fixture";
import { fakeDb } from "../../publish/harness";
import { setIdentityAuth, setLifecycleStore } from "../../stores";

applyEnvFixture();
const cleared = vi.hoisted(() => [] as string[]);
vi.mock("next/cache", () => ({ revalidateTag: (tag: string) => void cleared.push(tag), unstable_cache: <F>(fn: F) => fn }));

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

const { accountsDueForPurge, purgeAccount, PurgeIncomplete, PURGE_ORDER } =
  await import("@/lib/account/lifecycle/purge");
const { memoryLifecycleStore, newMemoryLifecycle, account } = await import("./memory-store");
const { HOSTED_HOSTS_TABLE } = await import("@/lib/account/lifecycle/store");

const NOW = new Date("2026-10-06T12:00:00.000Z");
let state = newMemoryLifecycle();

beforeEach(() => {
  state = newMemoryLifecycle();
  state.sites.push({ id: "site-1", user_id: "u-1", timezone: "UTC" });
  state.accounts.push(
    account({
      id: "u-1",
      deleted_at: "2026-09-06T12:00:00.000Z",
      purge_due_at: "2026-10-06T12:00:00.000Z",
    })
  );
  setLifecycleStore(memoryLifecycleStore(state));
});

afterEach(() => {
  setLifecycleStore(null);
});

function tables(): string[] {
  return state.deleted.map((step) => step.table);
}

describe("REQ-079 c7 — the enumerated sweep, one case per named class", () => {
  it("the account and the sign-in address it was reached at are gone", async () => {
    await purgeAccount("u-1");
    expect(tables()).toContain("users");
    // #468: the Supabase Auth user the account row's id names.
    expect(tables()).toContain("auth.users");
    expect(state.accounts).toEqual([]);
  });

  it("the site, its pages, drafts and measurements are gone", async () => {
    await purgeAccount("u-1");
    for (const table of ["sites", "publications", "drafts", "scans", "opportunities"]) {
      expect(tables(), `${table} was not purged`).toContain(table);
    }
    expect(state.sites).toEqual([]);
  });

  it("destination credentials are gone", async () => {
    await purgeAccount("u-1");
    expect(tables()).toContain("destinations");
  });

  it("drafts.grounded_fact is gone — with the row, not by blanking a column", async () => {
    await purgeAccount("u-1");
    const drafts = state.deleted.find((step) => step.table === "drafts");
    expect(drafts).toEqual({ table: "drafts", column: "site_id", values: ["site-1"] });
  });

  it("every fetched byte kept against one of the site's own scans is gone", async () => {
    await purgeAccount("u-1");
    expect(state.deleted.find((step) => step.table === "fetches" && step.column === "scan_id")).toEqual({
      table: "fetches",
      column: "scan_id",
      values: ["scan-1"],
    });
  });

  it("the text derived from those reads goes with them, by the scan it was read under", async () => {
    await purgeAccount("u-1");
    expect(state.deleted.find((step) => step.table === "fetch_text" && step.column === "scan_id")).toEqual({
      table: "fetch_text",
      column: "scan_id",
      values: ["scan-1"],
    });
  });

  it("the site's failed Settings reads go with it, by the site they were read for", async () => {
    await purgeAccount("u-1");
    expect(state.deleted.find((step) => step.table === "ops_events")).toEqual({
      table: "ops_events",
      column: "site_id",
      values: ["site-1"],
    });
  });

  it("the site's job invocations and CPU go with it, by the site they ran for", async () => {
    await purgeAccount("u-1");
    expect(state.deleted.find((step) => step.table === "job_days")).toEqual({ table: "job_days", column: "site_id", values: ["site-1"] });
  });

  it("what a paid pass read off the pages goes from the domain's profile, and its free scans' page reads with it", async () => {
    await purgeAccount("u-1");
    const at = tables().indexOf("site_profiles");
    expect(state.deleted.slice(at, at + 4)).toEqual([
      { table: "site_profiles", column: "domain", values: ["example.com"] },
      { table: "fetch_facts", column: "fetch_id", values: ["free-read-1"] },
      { table: "fetch_text", column: "fetch_id", values: ["free-read-1"] },
      { table: "fetches", column: "id", values: ["free-read-1"] },
    ]);
  });

  it("the danger-zone ticket goes with the account", async () => {
    await purgeAccount("u-1");
    expect(tables()).toContain("danger_tickets");
  });

  it("children go before their parents, so no delete is refused by a foreign key", async () => {
    await purgeAccount("u-1");
    const order = tables();
    const before = (child: string, parent: string): void => {
      expect(order.indexOf(child), `${child} must go before ${parent}`).toBeLessThan(
        order.indexOf(parent)
      );
    };
    before("page_verdicts", "publications");
    before("publications", "drafts");
    before("drafts", "opportunities");
    before("opportunities", "scans");
    before("fetch_facts", "fetches");
    before("fetch_text", "fetches");
    before("fetches", "scans");
    before("leads", "scans");
    before("scans", "sites");
    before("destinations", "sites");
    before("draft_days", "sites");
    before("danger_tickets", "sites");
    before("sites", "users");
    before("users", "auth.users");
  });

  it("an address-wide suppression is not purged — it is a person's opt-out, not an account's row", () => {
    expect(PURGE_ORDER.map((step) => step.table)).not.toContain("email_suppressions");
    expect(PURGE_ORDER.map((step) => step.table)).not.toContain("churned_contacts");
  });
});

it("a profile goes unless a free scan or another account uses its domain, and a founding place stays counted without its ids", async () => {
  setLifecycleStore(null);
  setIdentityAuth({ deleteUser: async () => ({ ok: true }) } as unknown as Parameters<typeof setIdentityAuth>[0]);
  const domains = ["free.example", "paid.example", "shared.example"];
  db.seed("sites", [...domains.map((domain) => ({ id: `s-${domain}`, user_id: "u-1", domain })), { id: "s-2", user_id: "u-2", domain: "shared.example" }]);
  db.seed("scans", [{ id: "f-1", site_id: null, domain: "free.example" }, { id: "p-1", site_id: "s-paid.example", domain: "paid.example" }]);
  db.seed("site_profiles", domains.map((domain) => ({ domain, site_name: "Kept", claims: ["read"] })));
  db.seed("offer_spots", ["u-1", "u-2"].map((user_id, i) => ({ place: i + 1, user_id, subscription_id: `sub_${user_id}`, taken_at: NOW.toISOString() })));
  const { placesTaken } = await import("@/lib/account/offer/places");
  const before = await placesTaken();
  await purgeAccount("u-1").finally(() => setIdentityAuth(null));
  expect(db.rows("site_profiles").map((row) => [row.domain, row.site_name, row.claims])).toEqual([["free.example", "Kept", []], ["shared.example", "Kept", ["read"]]]);
  expect(await placesTaken()).toEqual(before);
  expect(db.rows("offer_spots").map((row) => row.subscription_id)).toEqual(["erased:1", "sub_u-2"]);
  expect(JSON.stringify(db.rows("offer_spots"))).not.toContain("u-1");
});

describe("REQ-079 c7 — idempotent, resumable, and loud when it cannot finish", () => {
  it("running twice purges once and the second run is a no-op", async () => {
    expect(await purgeAccount("u-1")).toEqual({ purged: true });
    const first = tables();
    state.deleted.length = 0;

    expect(await purgeAccount("u-1")).toEqual({ purged: true });
    // The second run finds no site behind the account, so every site-,
    // scan-, draft- and publication-scoped step has an empty id list and
    // issues no delete at all. What is left is the five steps keyed on the
    // user id, each of which matches nothing and removes nothing.
    expect(first).toContain("drafts");
    expect(tables()).toEqual(["sites", "offer_spots", "signin_links", "users", "auth.users"]);
    expect(state.accounts).toEqual([]);
    expect(state.sites).toEqual([]);
  });

  it("each hosted address is released once, before the row naming it goes, however often the purge runs", async () => {
    state.hostedHosts = ["content.acme.com"];
    await purgeAccount("u-1");
    await purgeAccount("u-1");
    expect(state.deleted.filter((step) => step.table === HOSTED_HOSTS_TABLE)).toEqual([
      { table: HOSTED_HOSTS_TABLE, column: "hostname", values: ["content.acme.com"] },
    ]);
    expect(tables().indexOf(HOSTED_HOSTS_TABLE)).toBeLessThan(tables().indexOf("destinations"));
  });

  it("the purge clears the site's cached hosted pages", async () => {
    cleared.length = 0;
    await purgeAccount("u-1");
    expect(cleared).toContain("hosted:site:site-1");
  });

  it("an interrupted purge resumes and completes on the next run", async () => {
    state.refuseDelete = "scans";
    await expect(purgeAccount("u-1")).rejects.toBeInstanceOf(PurgeIncomplete);
    expect(tables()).not.toContain("users");
    state.refuseDelete = null;
    expect(await purgeAccount("u-1")).toEqual({ purged: true });
    expect(state.accounts).toEqual([]);
  });

  it("a purge that cannot delete a row raises rather than reporting success", async () => {
    state.refuseDelete = "users";
    await expect(purgeAccount("u-1")).rejects.toThrow(/could not clear users/);
  });

  it("a store that cannot be read is a fault, never an empty purge reported as done", async () => {
    state.unreadable = true;
    await expect(purgeAccount("u-1")).rejects.toBeInstanceOf(PurgeIncomplete);
    await expect(accountsDueForPurge(NOW)).rejects.toBeInstanceOf(PurgeIncomplete);
  });
});
