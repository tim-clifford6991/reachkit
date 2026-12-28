// The free first page on the real schema: what is paid once is paid once, and no one is shown what another person gave.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { FirstPageInput, FirstPageResult } from "@/lib/first-page";
import { applyEnvFixture } from "../mail/env-fixture";
import { sendCalls, sendMock } from "../mail/leads/send-mock";
import { applyMigrations, loopbackFetch, psql, psqlRows, resetSchema, REST_URL, SERVICE_ROLE_KEY } from "./substrate";

applyEnvFixture();
process.env.SUPABASE_URL = REST_URL;
process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE_ROLE_KEY;

const { written } = vi.hoisted(() => ({ written: [] as string[] }));
vi.mock("@/lib/mail/send", () => sendMock());
vi.mock("@/lib/egress", async (original) => ({ ...(await original<object>()), resolvesInDns: async (host: string) => !["only-www.com", "nowhere.com", "www.nowhere.com"].includes(host), publicRecordOf: async () => ({ kind: "none" }) }));
vi.mock("@/lib/first-page", () => ({
  firstPage: async (a: FirstPageInput): Promise<FirstPageResult> => {
    if (a.sentence === undefined && a.website.startsWith("covered")) return (await a.save({ version: 1, site: "read" }), { kind: "failed", reason: "no_question", why: "", retry: "no", cents: 19 });
    if (a.website.startsWith("covered")) expect(a.saved).toMatchObject({ site: "read" });
    if (a.sentence === undefined && a.website.startsWith("unreadable")) return { kind: "failed", reason: "site_unreadable", why: "", retry: "no", cents: 0 };
    written.push(a.website);
    if (a.website.startsWith("broken")) throw new Error("one half failed while the other still buys");
    await a.save({ version: 1 });
    await a.onStage({ done: "written" });
    const title = `Cakes from ${a.website}`, question = `Who bakes for ${a.website}?`;
    return {
      kind: "page",
      page: {
        question, nextQuestions: [], chatgpt: null, title, description: "", bodyMarkdown: "We bake.", facts: [], missing: { show: false, texts: [] }, cents: 20, writtenAt: new Date().toISOString(),
        business: { name: "Bakery", domain: a.website, country: "GB", language: "en", town: null, category: "bakery", sells: [], competitors: [], tone: null },
        draft: { title, body_md: "We bake.", meta: {}, grounded_fact: null, claim_check: null, rule_failures: [], hard_rules_passed: true },
      },
    };
  },
}));

const one = (sql: string): string => psqlRows(sql)[0]![0]!;

beforeAll(async () => {
  resetSchema();
  applyMigrations();
  psql(["-v", "ON_ERROR_STOP=1", "-c", "notify pgrst, 'reload schema';"]);
  vi.stubGlobal("fetch", loopbackFetch);
  const { dbAdmin } = await import("@/lib/db");
  await vi.waitFor(async () => expect((await dbAdmin().from("sites").select("id")).error).toBeNull(), { timeout: 10_000, interval: 250 });
}, 60_000);
afterAll(() => vi.unstubAllGlobals());

const visit = async (typed: string, network: string) => {
  const { enterWebsite } = await import("@/lib/free-page/visit");
  const answer = await enterWebsite({ typed, network: network as never, ref: null, cameFrom: null });
  if (answer.kind !== "visit") throw new Error(answer.because);
  return answer.visitId;
};
const give = async (visitId: string, typed: string, network: string) => (await import("@/lib/free-page/visit")).giveEmail({ visitId, typed, network: network as never });
const deliver = async (leadId: string) => (await import("@/lib/mail/leads/giveaway")).deliverFirstPage(leadId, new Date());
const lead = async (typed: string, email: string, network: string): Promise<string> => {
  const answer = await give(await visit(typed, network), email, network);
  if (answer.kind !== "page") throw new Error(answer.kind);
  return answer.leadId;
};

it("one website is written once, for two visitors and a job delivered twice, and each is mailed once", async () => {
  const first = await lead("bakery.com", "anna@example.com", "net-a"), second = await lead("https://bakery.com/cakes", "ben@example.com", "net-b");
  await Promise.all([deliver(first), deliver(first), deliver(second)]);
  await deliver(first);
  await deliver(second);
  expect(written).toEqual(["bakery.com"]);
  expect(new Set(sendCalls.map((mail) => (mail as unknown as { event: string }).event))).toEqual(new Set([first, second]));
  expect(one("select string_agg(distinct first_page_state, ',') from leads;")).toBe("sent");
});

it("a website that exists on www alone gets its page under its own name, and one that exists nowhere gets none", async () => {
  expect(one(`select domain from scans where id = '${await visit("https://www.only-www.com/menu", "net-w")}';`)).toBe("only-www.com");
  await expect(visit("nowhere.com", "net-w")).rejects.toThrow("not_found");
});

it("an address that had its page is answered the same for any website, and gets no second page", async () => {
  const again = await give(await visit("plumber.com", "net-c"), "Anna@example.com", "net-c");
  expect(again.kind).toBe("mailbox");
  expect(one("select count(*) from leads where domain = 'plumber.com';")).toBe("0");
});

it("a network's third new page of the day is kept, and nothing is paid for it", async () => {
  const [one_, two, three] = [await lead("one-shop.com", "c1@example.com", "net-d"), await lead("two-shop.com", "c2@example.com", "net-d"), await lead("three-shop.com", "c3@example.com", "net-d")];
  for (const id of [one_, two, three]) await deliver(id);
  expect(written).toEqual(["bakery.com", "one-shop.com", "two-shop.com"]);
  expect(one("select first_page->>'notBefore' is not null from scans where domain = 'three-shop.com';")).toBe("t");
});

it("a run holds its page against a retry, a late job and the visitor's words, until ten minutes are over", async () => {
  const bought = () => written.filter((website) => website === "broken.com").length;
  const { holdWithWords } = await import("@/lib/free-page/store");
  const id = await lead("broken.com", "e1@example.com", "net-g");
  const scan = one(`select scan_id from leads where id = '${id}';`);
  await deliver(id);
  // The run threw. Its claim stays, whatever time the next job believes it is.
  await deliver(id);
  await (await import("@/lib/mail/leads/giveaway")).deliverFirstPage(id, new Date(Date.now() + 3_600_000));
  await (await import("@/lib/mail/leads/giveaway")).deliverFirstPage(id, new Date(Date.now() - 3_600_000));
  expect(await holdWithWords(scan, { sentence: "Cafe." })).toBe(false);
  expect(bought()).toBe(1);
  psql(["-v", "ON_ERROR_STOP=1", "-c", `update scans set free_page_claimed_at = now() - interval '11 minutes' where id = '${scan}';`]);
  // Late by an hour in the queue, it still holds the page from now.
  await (await import("@/lib/mail/leads/giveaway")).deliverFirstPage(id, new Date(Date.now() - 3_600_000));
  await Promise.all([deliver(id), deliver(id)]);
  expect(bought()).toBe(2);
});

it("a website given up is tried again for its next visitor, and a kept page's age counts from the request", async () => {
  psql(["-v", "ON_ERROR_STOP=1", "-c", `update scans set free_page_state = 'refused', free_page_claimed_at = null, first_page = first_page || '{"tries": 4, "notBefore": "2026-01-01T00:00:00.000Z"}' where domain = 'broken.com';`]);
  await lead("broken.com", "e2@example.com", "net-h");
  expect(psqlRows("select free_page_state, first_page->>'tries' is null, first_page->'saved' is null from scans where domain = 'broken.com' and first_page is not null;")).toEqual([["writing", "t", "t"]]);

  psql(["-v", "ON_ERROR_STOP=1", "-c", "update scans set created_at = now() - interval '30 days', first_page = first_page || jsonb_build_object('notBefore', '2026-01-01T00:00:00.000Z') where domain = 'three-shop.com';"]);
  await deliver(one("select id from leads where domain = 'three-shop.com';"));
  expect(written).toContain("three-shop.com");
});

it("two presses at the same moment are one lead", async () => {
  const id = await visit("twice-shop.com", "net-i");
  const [first, second] = await Promise.all([give(id, "f1@example.com", "net-i"), give(id, "f1@example.com", "net-i")]);
  expect([first.kind, second.kind]).toEqual(["page", "page"]);
  expect(one("select count(*) from leads where domain = 'twice-shop.com';")).toBe("1");
});

it("a page written from one visitor's words is shown to that visitor alone", async () => {
  const [{ tellBusiness }, { leadStore }, { pageRowFor }] = await Promise.all([import("@/lib/free-page/visit"), import("@/lib/mail/leads/store"), import("@/lib/free-page/store")]);
  const mine = await lead("unreadable-cafe.com", "d1@example.com", "net-e");
  await deliver(mine);
  const read = await leadStore().readLead(mine);
  const row = read.ok ? read.lead! : null;
  expect(await tellBusiness(row!, "Cafe in Leeds.", { chars: 1000, network: "net-e" as never })).toBe(true);
  await deliver(mine);
  const stranger = await visit("unreadable-cafe.com", "net-f");
  const [own, other] = await Promise.all([row!.scan_id, stranger].map((id) => pageRowFor({ id, domain: "unreadable-cafe.com" })));
  expect(own?.state).toBe("written");
  expect(other?.record.page).toBeUndefined();
});

it("a website with nothing left to write asks its visitor once, and the page keeps what was read of it", async () => {
  const [{ tellBusiness }, { leadStore }, { pageRowFor }, { standingOf }] = await Promise.all([import("@/lib/free-page/visit"), import("@/lib/mail/leads/store"), import("@/lib/free-page/store"), import("@/lib/free-page/standing")]);
  const mine = await lead("covered-shop.com", "g1@example.com", "net-j");
  await deliver(mine);
  const read = await leadStore().readLead(mine), row = read.ok ? read.lead! : null;
  const standing = async () => standingOf((await pageRowFor({ id: row!.scan_id, domain: "covered-shop.com" }))!);
  expect(await standing()).toEqual({ kind: "ask", because: "no_question" });
  expect(await tellBusiness(row!, "We also bake at night.", { chars: 1000, network: "net-j" as never })).toBe(true);
  await deliver(mine);
  expect(await standing()).toMatchObject({ kind: "page", words: true });
});

it("the page a buyer read is their site's first draft once, as stored", async () => {
  const { owedTopic, draftOwed } = await import("@/lib/free-page/live");
  const user = one("insert into users (email, plan_status, paid_through) values ('anna@example.com', 'active', now() + interval '1 year') returning id;");
  const site = one(`insert into sites (user_id, domain, timezone, provisioned_from_scan_id) values ('${user}', 'bakery.com', 'Europe/London', (select scan_id from leads where email = 'anna@example.com')) returning id;`);
  const topic = (await owedTopic(site, new Date()))!;
  const asked = { siteId: site, opportunity: { id: topic, targetQuery: "Who bakes for bakery.com?" }, publishDate: "2027-01-04" };
  const draft = await draftOwed(asked);
  expect(one(`select title || ' / ' || body_md || ' / ' || state || ' / ' || hard_rules_passed from drafts where id = '${draft}';`)).toBe("Cakes from bakery.com / We bake. / generating / true");
  expect([await owedTopic(site, new Date()), await draftOwed(asked)]).toEqual([null, null]);
  // The run that made it died before review, and the hourly check ended the draft: the page is owed again.
  psql(["-v", "ON_ERROR_STOP=1", "-c", `update drafts set state = 'skipped', scheduled_for = null, transitions = '[{"from": "generating", "to": "skipped", "reason": "step_failed:interrupted"}]' where id = '${draft}'; update opportunities set status = 'open' where id = '${topic}';`]);
  expect(await owedTopic(site, new Date())).toBe(topic);
  expect(written.filter((website) => website === "bakery.com")).toHaveLength(1);
});

it("a website corrected before its address was live takes the address along and leaves nothing of the wrong one waiting", async () => {
  const run = (sql: string) => psql(["-v", "ON_ERROR_STOP=1", "-c", sql]);
  const { saveDomain } = await import("@/lib/market/changes");
  const { liveSetupStore } = await import("@/app/(account)/setup/_setup/store");
  const { owedTopic, draftOwed } = await import("@/lib/free-page/live");
  const { firstPageToCome } = await import("@/lib/publish/publishable/first");
  const site = one("select id from sites where domain = 'bakery.com';"), topic = (await owedTopic(site, new Date()))!;
  const other = one("insert into users (email, plan_status) values ('other@example.com', 'active') returning id;");
  run(`insert into sites (user_id, domain) values ('${other}', 'other.com'); insert into destinations (site_id, kind, health, hostname, hostname_state) select id, 'hosted', 'expired', 'content.bakery.de', 'pending_dns' from sites where domain = 'other.com';`);
  await liveSetupStore().commitSetup({ siteId: site, submission: { domain: "bakery.com", timezone: null }, hostname: "blog.bakery.com" });
  expect(await liveSetupStore().heldHost(site)).toBe("blog.bakery.com");
  const draft = await draftOwed({ siteId: site, opportunity: { id: topic, targetQuery: "Who bakes for bakery.com?" }, publishDate: "2027-01-05" });
  // Already in review as the site's first page, which holds back the days after it.
  run(`update drafts set state = 'in_review', transitions = '[{"from": "generating", "to": "in_review"}]', meta = meta || '{"first_page": true, "next_from": "2027-01-09"}' where id = '${draft}';`);
  expect(await firstPageToCome(site)).toBe(false);

  expect(await saveDomain({ siteId: site, domain: "bakery.de" })).toEqual({ ok: true, changed: true, moved: true });
  const stands = `select s.domain, d.hostname, d.hostname_state, coalesce(s.country, 'none') from sites s join destinations d on d.site_id = s.id where s.id = '${site}';`;
  expect(psqlRows(stands)).toEqual([["bakery.de", "content-2.bakery.de", "pending_dns", "none"]]);
  expect(psqlRows(`select d.state, d.scheduled_for is null, o.status from drafts d join opportunities o on o.id = d.opportunity_id where d.id = '${draft}';`)).toEqual([["skipped", "t", "dismissed"]]);
  expect([await firstPageToCome(site), one(`select meta ?| array['first_page', 'free_page', 'next_from'] from drafts where id = '${draft}';`)]).toEqual([true, "f"]);
  expect(await owedTopic(site, new Date())).toBeNull();

  // Back at the website they bought for, its page is owed again; once live, the address never moves.
  await saveDomain({ siteId: site, domain: "bakery.com" });
  expect(await owedTopic(site, new Date())).toBe(topic);
  run(`update destinations set hostname_state = 'live' where site_id = '${site}';`);
  await saveDomain({ siteId: site, domain: "bakery.de" });
  expect(psqlRows(stands)[0]!.slice(0, 3)).toEqual(["bakery.de", "content.bakery.com", "live"]);

  // Changed and changed back while live: a page published in between keeps its topic and its waiting edit, the rest is left.
  const scan = one("insert into scans (domain, tier, status) values ('bakery.de', 'free', 'done') returning id;");
  const topicOf = (question: string) => one(`insert into opportunities (site_id, scan_id, type, family, target_query, target_ref, proposed_slug, fit_band, effort, evidence, acceptance, status) values ('${site}', '${scan}', 'answer_page', 'write', '${question}', '${question}', 'bread', 'winnable', 0.5, '{"family":"write"}', '{}', 'queued') returning id;`);
  const [out, idle] = [topicOf("Who delivers bread?"), topicOf("Who bakes rolls?")];
  const draftOf = (of: string, state: string) => one(`insert into drafts (site_id, opportunity_id, state, title, body_md) values ('${site}', '${of}', '${state}', 'Bread', 'We bake.') returning id;`);
  run(`insert into publications (draft_id, site_id, destination) values ('${draftOf(out, "published")}', '${site}', 'hosted');`);
  const [edit, waiting] = [draftOf(out, "in_review"), draftOf(idle, "in_review")];
  await saveDomain({ siteId: site, domain: "bakery.com" });
  await (await import("@/lib/opportunities/leave-website")).leaveWebsite(site);
  expect(psqlRows(`select o.status, d.state from drafts d join opportunities o on o.id = d.opportunity_id where d.id in ('${edit}', '${waiting}') order by d.state;`)).toEqual([["queued", "in_review"], ["dismissed", "skipped"]]);
});

it("an address that goes live while an older check runs stays connected, and one live when a check began can still be stored as broken", async () => {
  const run = (sql: string) => psql(["-v", "ON_ERROR_STOP=1", "-c", sql]);
  const { checkHealth, storePress } = await import("@/lib/publish/destinations/health");
  const { writeHostnameState } = await import("@/lib/publish/destinations/hosted/hostname");
  const user = one("insert into users (email, plan_status) values ('overlap@example.com', 'active') returning id;");
  const site = one(`insert into sites (user_id, domain) values ('${user}', 'overlap.com') returning id;`);
  const id = one(`insert into destinations (site_id, kind, health, hostname, hostname_state, hostname_checked_at) values ('${site}', 'hosted', 'expired', 'content.overlap.com', 'pending_dns', now()) returning id;`);
  const stored = () => psqlRows(`select hostname_state, health from destinations where id = '${id}';`)[0];
  // The other check's result lands between the older check's read and its write.
  let overtaken = 0;
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "PATCH" && /"(expired|pending_dns)"/.test(String(init.body))) {
      overtaken += 1;
      run(`update destinations set hostname_state = 'live', health = 'ok', health_reason = null where id = '${id}';`);
    }
    return loopbackFetch(input, init);
  });
  try {
    for (const older of [
      () => storePress(id, { asked: true, dns: { state: "not_yet" } }),
      () => checkHealth(id),
      () => writeHostnameState({ destinationId: id, state: "pending_dns", at: new Date() }),
    ]) {
      run(`update destinations set hostname_state = 'pending_dns', health = 'expired' where id = '${id}';`);
      await older();
      expect(stored()).toEqual(["live", "ok"]);
    }
    expect(overtaken).toBe(3);
  } finally {
    vi.stubGlobal("fetch", loopbackFetch);
  }
  await checkHealth(id);
  expect(stored()).toEqual(["live", "expired"]);
});
