// tests/publish/destinations/hosted/hostname.test.ts — SPEC §5 (2026-09-12)
//
// The host a customer's pages are served at: whether it is free, whether it
// is on the project, which of §5's two words the customer reads, and how
// often the vendor is asked. Only the domain list's verification and a record
// naming the site's edge read "live"; `verified` alone is ownership.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../harness";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

type Answer =
  | { ok: true; attached: true; verified: boolean; challenge?: null }
  | { ok: false; because: "not_configured" | "elsewhere" | "no_answer" };

const vendor = vi.hoisted(() => ({
  answer: { ok: true, attached: true, verified: false } as Answer,
  asked: [] as string[],
}));
// The one record public DNS answers for the host: where it points, or the resolver's code. `every` is a wildcard's.
const cname = vi.hoisted(() => ({ target: "", code: "", every: "", doubled: "" }));
vi.mock("node:dns", () => ({ default: { promises: { resolveCname: async (name: string) => {
  if (name.endsWith(".example.com.example.com") && cname.doubled !== "") return [cname.doubled];
  const made = name.startsWith("reachkit-check-");
  const code = made ? (cname.every === "" ? "ENOTFOUND" : "") : cname.code;
  if (code !== "") throw Object.assign(new Error(code), { code });
  return [made ? cname.every : cname.target];
} } } }));
// The secure page answers; what a miss does is `hostedHealth`'s, proven in the pull request.
vi.mock("@/lib/egress", async (actual) => ({ ...(await actual<Record<string, unknown>>()), httpsRead: async () => "pass" }));
vi.mock("@/lib/vendors/vercel/domains", () => ({
  addProjectDomain: async (hostname: string) => {
    vendor.asked.push(hostname);
    return vendor.answer;
  },
  domainPointsHere: async () => true,
}));
const cleared = vi.hoisted(() => [] as unknown[]);
vi.mock("next/cache", () => ({ revalidateTag: (...a: unknown[]) => void cleared.push(a), unstable_cache: <F>(fn: F) => fn }));

function answers(answer: Answer): void {
  vendor.answer = answer;
}

const { hostnameTaken, syncHostname } = await import(
  "@/lib/publish/destinations/hosted/hostname"
);
const { storePress } = await import("@/lib/publish/destinations/health");
const { supabaseLifecycleStore } = await import("@/lib/account/lifecycle/store");
const { env } = await import("@/lib/config/env");

beforeEach(() => {
  db.reset();
  vendor.asked.length = 0;
  answers({ ok: true, attached: true, verified: false });
  // The seeded host predates the cutover, so its record names the shared edge.
  Object.assign(cname, { target: env.HOSTED_EDGE_CNAME_TARGET, code: "", every: "", doubled: "" });
});

const NOW = new Date("2026-09-12T12:00:00.000Z");
const AGES_AGO = "2026-09-10T00:00:00.000Z";

async function sync(now: Date = NOW): Promise<"pending_dns" | "live"> {
  return (await syncHostname({ destinationId: "dest-1", hostname: "blog.example.com", now })).state;
}

function seedDestination(over: Record<string, unknown> = {}): void {
  db.seed("destinations", [
    {
      id: "dest-1",
      site_id: "site-1",
      kind: "hosted",
      health: "expired",
      hostname: "blog.example.com",
      hostname_state: "pending_dns",
      deleted_at: null, created_at: AGES_AGO,
      ...over,
    },
  ]);
}

describe('§5 — "refusing an … already-taken label in one written line"', () => {
  it("a host another site already serves at is taken", async () => {
    seedDestination();
    await expect(
      hostnameTaken({ hostname: "blog.example.com", exceptSiteId: "site-2" })
    ).resolves.toBe(true);
  });

  it("**a founder's own host is not taken from them** — the row that a bare existence check fails", async () => {
    seedDestination();
    await expect(
      hostnameTaken({ hostname: "blog.example.com", exceptSiteId: "site-1" })
    ).resolves.toBe(false);
  });

  it("a host nobody holds is free", async () => {
    seedDestination();
    await expect(hostnameTaken({ hostname: "news.example.com" })).resolves.toBe(false);
  });

  const shop = "shop.example.net";
  it.each([
    ["a free name", { code: "ENOTFOUND" }, false],
    ["a name in use", { target: shop }, true],
    ["a name only a wildcard answers", { target: shop, every: shop }, false],
    ["a name in use beside a wildcard", { target: shop, every: "parked.example.net" }, true],
    ["our own record already set", { target: `site9.${env.HOSTED_EDGE_CNAME_TARGET}` }, false],
    ["DNS silent", { code: "ESERVFAIL" }, false],
  ])("public DNS: %s", async (_name, answer, taken) => {
    Object.assign(cname, answer);
    expect(await hostnameTaken({ hostname: "content.example.com", exceptSiteId: "site-1" })).toBe(taken);
  });

  it("an address the site already holds stays, whatever DNS says", async () => {
    seedDestination();
    cname.target = shop;
    expect(await hostnameTaken({ hostname: "blog.example.com", exceptSiteId: "site-1" })).toBe(false);
  });

  it.each([
    ["a wildcard's answer is no line found yet", shop, { state: "not_yet" }],
    ["a line that really points elsewhere is still said", "", { state: "points_elsewhere", target: shop }],
  ])("%s", async (_name, every, said) => {
    Object.assign(cname, { target: shop, every });
    const { checkPublicDns } = await import("@/lib/publish/destinations/hosted/dns-check");
    expect(await checkPublicDns({ hostname: "content.example.com", edge: env.HOSTED_EDGE_CNAME_TARGET })).toEqual(said);
  });

  it.each([
    ["the full address pasted, so the domain is there twice", { code: "ENOTFOUND", doubled: env.HOSTED_EDGE_CNAME_TARGET }, { state: "not_yet", shortName: "content" }],
    ["the same beside a wildcard", { target: shop, every: shop, doubled: env.HOSTED_EDGE_CNAME_TARGET }, { state: "not_yet", shortName: "content" }],
    ["a doubled name only a wildcard answers", { target: shop, every: shop, doubled: shop }, { state: "not_yet" }],
  ])("%s", async (_name, answer, said) => {
    Object.assign(cname, answer);
    const { checkPublicDns } = await import("@/lib/publish/destinations/hosted/dns-check");
    expect(await checkPublicDns({ hostname: "content.example.com", edge: env.HOSTED_EDGE_CNAME_TARGET })).toEqual(said);
  });

  it("a disconnected destination holds nothing: its host is free again", async () => {
    seedDestination({ deleted_at: "2026-09-11T00:00:00.000Z" });
    await expect(
      hostnameTaken({ hostname: "blog.example.com", exceptSiteId: "site-2" })
    ).resolves.toBe(false);
  });

  it("ReachKit's own address is given to no new site, and a purge releases only the customer's", async () => {
    const row = { site_id: "site-1", kind: "hosted", deleted_at: null };
    db.seed("sites", [{ id: "site-1", user_id: "u-1" }]);
    db.seed("destinations", [{ ...row, id: "d-1", hostname: "blog.example.com" }, { ...row, id: "d-2", hostname: "demo.reachkit.app" }]);
    expect(await hostnameTaken({ hostname: "www.reachkit.app", exceptSiteId: "site-2" })).toBe(true);
    expect(await supabaseLifecycleStore().purgeScope("u-1")).toMatchObject({ ok: true, scope: { hostedHosts: ["blog.example.com"] } });
  });
});

describe("a customer's press stores what it answered", () => {
  const elsewhere = { state: "points_elsewhere", target: "old-host.example.net" } as const;
  const challenge = { why: "challenge", record: { type: "TXT", name: "_vercel.example.com", value: "x" }, zone: "example.com" } as const;

  it.each([
    ["a wrong line", { asked: true, dns: elsewhere }, "dns_elsewhere"],
    ["a wrong line the vendor was not asked about", { asked: false, dns: elsewhere }, "dns_elsewhere"],
    ["no line", { asked: true, dns: { state: "not_yet" } }, "dns_unset"],
    ["a right line being made secure", { asked: true, hold: { why: "securing" }, dns: { state: "points_here" } }, "unreachable"],
    ["a proof still asked for", { asked: true, hold: challenge, dns: { state: "points_here" } }, "destination_rejected"],
    ["a proof asked for while the line is wrong", { asked: true, hold: challenge, dns: elsewhere }, "dns_elsewhere"],
    ["a right line not verified, with no second one to show", { asked: true, dns: { state: "points_here" } }, "unreachable"],
    ["a right line the vendor was not asked about", { asked: false, dns: { state: "points_here" } }, "unreachable"],
    ["nothing learned", { asked: false, dns: { state: "unknown" } }, "never_connected"],
  ] as const)("%s", async (_name, found, reason) => {
    seedDestination({ health_reason: "never_connected", last_checked_at: AGES_AGO });
    await storePress("dest-1", found);
    expect(db.rows("destinations")[0]).toMatchObject({ health: "expired", health_reason: reason, ...(found.asked ? {} : { last_checked_at: AGES_AGO }) });
  });

  it("a refusal not asked about again stands", async () => {
    seedDestination({ health_reason: "destination_rejected", last_checked_at: AGES_AGO });
    await storePress("dest-1", { asked: false, dns: { state: "points_here" } });
    expect(db.rows("destinations")[0]).toMatchObject({ health_reason: "destination_rejected" });
  });

  it("a host once live is left to the hourly check", async () => {
    seedDestination({ health: "ok", health_reason: null, hostname_state: "live" });
    await storePress("dest-1", { asked: true, dns: elsewhere });
    expect(db.rows("destinations")[0]).toMatchObject({ health: "ok", health_reason: null });
  });
});

describe("§5 — the hostname is attached, and the customer reads one of two words", () => {
  it("a host the domain list has not verified is waiting for DNS — and it is attached anyway", async () => {
    // A certificate is issued when the record resolves, which needs the host
    // on the project already: attaching only after DNS would deadlock.
    seedDestination();
    await expect(sync()).resolves.toBe("pending_dns");
    expect(vendor.asked).toEqual(["blog.example.com"]);
    expect(db.rows("destinations")[0]?.hostname_state).toBe("pending_dns");
  });

  it("**only the domain list's own verification reads live**", async () => {
    seedDestination();
    answers({ ok: true, attached: true, verified: true });
    await expect(sync()).resolves.toBe("live");
    expect(db.rows("destinations")[0]?.hostname_state).toBe("live");
  });

  it("a waiting host found live is healthy, and the next hourly check asks the vendor nothing", async () => {
    seedDestination({ health_reason: "dns_unset", broken_mail_sent_at: AGES_AGO });
    db.seed("sites", [{ id: "site-1", domain: "example.com" }]);
    answers({ ok: true, attached: true, verified: true });
    const { checkHealth } = await import("@/lib/publish/destinations/health/check");
    await checkHealth("dest-1");
    db.rows("destinations")[0]!.hostname_checked_at = AGES_AGO;
    await checkHealth("dest-1");
    expect(vendor.asked).toEqual(["blog.example.com"]);
    expect(db.rows("destinations")[0]).toMatchObject({ hostname_state: "live", health: "ok", health_reason: null, broken_mail_sent_at: null });
  });

  it.each([
    ["a test customer's recovers from a stored breakage", "content.rk-0123456789abcdef.test", "expired", { health: "ok", health_reason: null, broken_mail_sent_at: null }],
    ["a real one's breaks", "blog.example.com", "ok", { health: "expired", health_reason: "dns_unset" }],
  ])("a live address public DNS has no record of: %s", async (_name, hostname, health, after) => {
    seedDestination({ hostname, hostname_state: "live", health, broken_mail_sent_at: AGES_AGO });
    cname.code = "ENOTFOUND";
    await (await import("@/lib/publish/destinations/health")).checkHealth("dest-1");
    expect(db.rows("destinations")[0]).toMatchObject(after);
  });

  it("**a deployment with no token never reads live** — the row a resolved record would have lied about", async () => {
    // Nothing is attached, so a pointed record gets the platform's 404.
    seedDestination();
    answers({ ok: false, because: "not_configured" });
    await expect(sync()).resolves.toBe("pending_dns");
    expect(db.rows("destinations")[0]?.hostname_state).toBe("pending_dns");
  });

  it("a host claimed after the cutover is live only once its record names this site, never on a departed customer's record", async () => {
    seedDestination({ created_at: "2027-01-01T00:00:00.000Z" });
    answers({ ok: true, attached: true, verified: true });
    cname.target = env.HOSTED_EDGE_CNAME_TARGET;
    await expect(sync()).resolves.toBe("pending_dns");
    cname.target = `site1.${env.HOSTED_EDGE_CNAME_TARGET}`;
    await expect(sync(new Date(NOW.getTime() + 2 * 3_600_000))).resolves.toBe("live");
  });

  it("a host another project holds is an answer, and it is not live", async () => {
    seedDestination();
    answers({ ok: false, because: "elsewhere" });
    await expect(sync()).resolves.toBe("pending_dns");
  });

  it("**asked once an hour, not once a pass** — the scheduled path's cost", async () => {
    seedDestination();
    await sync();
    await sync(new Date(NOW.getTime() + 60_000));
    expect(vendor.asked).toEqual(["blog.example.com"]);
  });

  it("once the window has passed it asks again, which is how an unreachable save heals", async () => {
    seedDestination({ hostname_checked_at: AGES_AGO });
    answers({ ok: true, attached: true, verified: true });
    await expect(sync()).resolves.toBe("live");
    expect(vendor.asked).toEqual(["blog.example.com"]);
    expect(db.rows("destinations")).toHaveLength(1);
  });

  it("what the vendor answered never reaches the row — only the state and the date it was asked", async () => {
    seedDestination();
    await sync();
    const row = db.rows("destinations")[0] ?? {};
    expect(Object.keys(row)).not.toContain("vendor");
    expect(JSON.stringify(row)).not.toContain("verified");
    expect(typeof row.hostname_checked_at).toBe("string");
  });
});

describe("the job that refreshes hosted health, run twice", () => {
  it("a waiting host whose record points elsewhere is never healthy, and stays due at the short clock", async () => {
    cname.target = "elsewhere.example.net";
    seedDestination({ last_checked_at: AGES_AGO, health_changed_at: AGES_AGO });
    db.seed("sites", [{ id: "site-1", domain: "example.com" }]);
    const { checkHealth } = await import("@/lib/publish/destinations/health/check");
    const { destinationsDueHealth } = await import("@/lib/publish/destinations/health/due");
    await checkHealth("dest-1");
    await expect(checkHealth("dest-1")).resolves.toMatchObject({ health: "expired", reason: "dns_elsewhere" });
    await expect(destinationsDueHealth(new Date(Date.now() + 3_600_000))).resolves.toEqual(["dest-1"]);
  });
});

it("a homepage nobody has put live is never served, whoever asks; put live, it is served and its host's cached answers are cleared", async () => {
  const name = "cornerbakery.com", homepage = { kind: "shop" };
  seedDestination({ hostname: name });
  db.seed("users", [{ id: "u1", deleted_at: null }]);
  db.seed("sites", [{ id: "site-1", user_id: "u1", domain: name, market: { homepage }, hosted_serving_ends_at: null }]);
  db.seed("site_profile_edits", [{ site_id: "site-1", answers: { own: { phone: "(512) 555-0142" } } }]);
  answers({ ok: true, attached: true, verified: true });
  const [{ putLive }, { checkHostnameNow }, { checkHealth }, { resolveHost }] = await Promise.all([import("@/lib/site-start/going-live"), import("@/lib/publish/destinations/hosted/hostname"), import("@/lib/publish/destinations/health/check"), import("@/app/(hosted)/resolve-host")]);

  await checkHealth("dest-1");
  await checkHostnameNow({ siteId: "site-1", hostname: name, destinationId: "dest-1" });
  // With nothing it offers there is no homepage to put live, for us either.
  expect(await putLive("site-1")).toEqual({ at: "needs", name, needs: ["offers"] });
  expect([vendor.asked, await resolveHost(name)]).toEqual([[], { kind: "unknown" }]);

  db.rows("site_profile_edits")[0]!.answers = { own: { phone: "(512) 555-0142", offers: [{ name: "Country sourdough" }] } };
  cleared.length = 0;
  expect(await putLive("site-1")).toEqual({ at: "live", name });
  expect(await resolveHost(name)).toMatchObject({ kind: "site", siteId: "site-1", host: name });
  expect(cleared).toEqual(expect.arrayContaining([["hosted:site:site-1", { expire: 0 }], [`hosted:host:${name}`, { expire: 0 }]]));
});
