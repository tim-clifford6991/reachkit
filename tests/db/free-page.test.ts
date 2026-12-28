// The free first page on the real schema: what is paid once is paid once, and no one is shown what another person gave.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { FirstPageInput, FirstPageResult } from "@/lib/first-page";
import { applyEnvFixture } from "../mail/env-fixture";
import { sendCalls, sendMock } from "../mail/leads/send-mock";
import { applyMigrations, loopbackFetch, psql, psqlRows, resetSchema, REST_URL, SERVICE_ROLE_KEY } from "./substrate";

applyEnvFixture();
process.env.SUPABASE_URL = REST_URL;
process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE_ROLE_KEY;

/** `told`: each answer a run was given, with the row it paid on. `read`: each run on a website alone. `opens`: websites that did not load before and do now. */
const { written, told, read, opens, during } = vi.hoisted(() => ({ written: [] as string[], told: [] as string[][], read: [] as string[], opens: new Set<string>(), during: [] as (() => Promise<unknown>)[] }));
vi.mock("@/lib/mail/send", () => sendMock());
vi.mock(import("@/lib/account/identity/auth"), async (original) => ({ ...(await original()), identityAuth: () => ({ deleteUser: async () => ({ ok: true }) }) as never }));
vi.mock("@/lib/egress", async (original) => ({ ...(await original<object>()), resolvesInDns: async (host: string) => !["only-www.com", "nowhere.com", "www.nowhere.com"].includes(host), publicRecordOf: async () => ({ kind: "none" }) }));
vi.mock("@/lib/first-page", () => ({
  firstPage: async (a: FirstPageInput): Promise<FirstPageResult> => {
    if (a.sentence !== undefined) told.push([a.scanId, a.sentence]);
    else if (a.upTo === "page") read.push(a.website);
    if (a.sentence?.startsWith("Nothing")) return { kind: "failed", reason: "stopped_by_check", why: "", retry: "no", cents: 9 };
    if (a.upTo === "read") await during.pop()?.();
    if (opens.has(a.website) && a.upTo === "read") return (await a.save({ version: 1 }), { kind: "read", pages: 3 });
    if (a.sentence === undefined && a.website.startsWith("covered")) return (await a.save({ version: 1, site: "read" }), { kind: "failed", reason: "no_question", why: "", retry: "no", cents: 19 });
    if (a.website.startsWith("covered")) expect(a.saved).toMatchObject({ site: "read" });
    if (a.sentence === undefined && a.website.startsWith("unreadable") && !opens.has(a.website)) return { kind: "failed", reason: "site_unreadable", why: "", retry: "no", cents: 0 };
    written.push(a.website);
    if (a.website.startsWith("broken")) throw new Error("one half failed while the other still buys");
    await a.save({ version: 1 });
    await a.onStage({ done: "written" });
    const title = `Cakes from ${a.website}`, question = a.sentence === undefined ? `Who bakes for ${a.website}?` : `Who sells: ${a.sentence}`;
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
  // Supabase's own default, so a delete reaches every table as it does in production.
  psql(["-v", "ON_ERROR_STOP=1", "-c", "alter default privileges in schema public grant all on tables to service_role;"]);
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
  expect(psqlRows("select read, count(*) from ops_events where kind = 'owner-digest' group by read order by read;")).toEqual([["free-page-asked", "5"], ["free-page-delivered", "4"], ["free-page-kept", "1"]]);
});

it("a run holds its page against a retry, a late job and the visitor's words, until ten minutes are over", async () => {
  const bought = () => written.filter((website) => website === "broken.com").length;
  const { holdWithWords, pageRowFor } = await import("@/lib/free-page/store");
  const id = await lead("broken.com", "e1@example.com", "net-g");
  const scan = one(`select scan_id from leads where id = '${id}';`);
  await deliver(id);
  // The run threw. Its claim stays, whatever time the next job believes it is.
  await deliver(id);
  await (await import("@/lib/mail/leads/giveaway")).deliverFirstPage(id, new Date(Date.now() + 3_600_000));
  await (await import("@/lib/mail/leads/giveaway")).deliverFirstPage(id, new Date(Date.now() - 3_600_000));
  expect(await holdWithWords(scan, (await pageRowFor({ id: scan, domain: "broken.com" }))!, { sentence: "Cafe." })).toBe(false);
  expect(one("select count(*) from scans where domain = 'broken.com';")).toBe("1");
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

const asked = async (domain: string, first: 0 | 1 = 0) => {
  const [{ tellBusiness }, { leadStore }, { pageRowFor, finishedPage }, { standingOf }, { dueFlowPages }] = await Promise.all([import("@/lib/free-page/visit"), import("@/lib/mail/leads/store"), import("@/lib/free-page/store"), import("@/lib/free-page/standing"), import("@/lib/free-page/deliver")]);
  const row = async (id: string) => leadStore().readLead(id).then((got) => (got.ok ? got.lead! : null)!);
  const ids = [await lead(domain, `1@${domain}`, `net-1${domain}`), await lead(domain, `2@${domain}`, `net-2${domain}`)];
  for (const id of ids) await deliver(id);
  // Asked by mail once, however often the hourly job passes.
  for (let hour = 0; hour < 2; hour++) expect((await dueFlowPages(new Date())).filter((id) => ids.includes(id))).toEqual([]);
  told.length = 0;
  return {
    early: ids[first]!, late: ids[1 - first]!, row,
    due: async () => (await dueFlowPages(new Date())).filter((id) => ids.includes(id)),
    standing: async (id: string) => standingOf((await pageRowFor({ id: (await row(id)).scan_id, domain }))!),
    page: async (id: string) => (await finishedPage((await row(id)).scan_id))?.question ?? null,
    tell: async (id: string, words: string) => tellBusiness(await row(id), words, { chars: 1000, network: `net-${id}` as never }),
    mails: (id: string) => [...new Set(sendCalls.map((mail) => (mail as unknown as { event: string }).event).filter((event) => event.startsWith(id)))],
  };
};
const KINDS = [["covered", 0], ["covered", 1], ["unreadable", 0], ["unreadable", 1]] as const;

it.each(KINDS)("two people asked about one %s website, person %i first: each answer makes its own page on its own budget, and no one else gets it", async (kind, first) => {
  const domain = `${kind}-both-${first}.com`, p = await asked(domain, first);
  expect(await p.tell(p.early, "Cakes.")).toBe(true);
  expect([(await p.standing(p.early)).kind, (await p.standing(p.late)).kind]).toEqual(["writing", "ask"]);
  // The press's own job was lost: the hourly one takes the answer up, and leaves whoever has not answered asked.
  expect(await p.due()).toEqual([p.early]);
  await deliver(p.early);
  expect([(await p.standing(p.late)).kind, await p.page(p.late)]).toEqual(["ask", null]);
  expect(await p.tell(p.late, "Bread.")).toBe(true);
  expect(await p.tell(p.late, "Pressed again.")).toBe(false);
  expect(await p.due()).toEqual([p.late]);
  await deliver(p.late);
  await p.due();
  expect(told).toEqual([[(await p.row(p.early)).scan_id, "Cakes."], [(await p.row(p.late)).scan_id, "Bread."]]);
  expect([await p.page(p.early), await p.page(p.late)]).toEqual(["Who sells: Cakes.", "Who sells: Bread."]);
  expect([p.mails(p.early), p.mails(p.late)]).toEqual([[`${p.early}/asked`, p.early], [`${p.late}/asked`, p.late]]);

  // A later visitor is asked at once: nothing of the website is bought again, and no way to a page leads to another's words.
  const third = await lead(domain, `3@${domain}`, `net-3${domain}`), scan = (await p.row(third)).scan_id;
  await deliver(third);
  expect([(await p.standing(third)).kind, await p.page(third), read.filter((website) => website === domain).length]).toEqual(["ask", null, 1]);
  const [{ boughtPage, owedTopic }, { freePageSearch }] = await Promise.all([import("@/lib/free-page/live"), import("@/lib/mail/leads/store")]);
  const site = one(`with buyer as (insert into users (email, plan_status) values ('3@${domain}', 'active') returning id) insert into sites (user_id, domain, provisioned_from_scan_id) select id, '${domain}', '${scan}' from buyer returning id;`);
  expect([await boughtPage(site), await owedTopic(site, new Date()), await freePageSearch(site)]).toEqual([null, null, null]);
  psql(["-v", "ON_ERROR_STOP=1", "-c", `update sites set provisioned_from_scan_id = '${(await p.row(p.late)).scan_id}' where id = '${site}';`]);
  expect((await boughtPage(site))?.page.question).toBe("Who sells: Bread.");
}, 30_000);

it.each(KINDS)("two people asked about one %s website, person %i first: an answer that makes no page ends for its giver alone", async (kind, first) => {
  const p = await asked(`${kind}-ends-${first}.com`, first);
  await Promise.all([p.tell(p.early, "Nothing much."), p.tell(p.late, "Bread.")]);
  await Promise.all([deliver(p.early), deliver(p.late)]);
  expect([(await p.standing(p.early)).kind, await p.page(p.late)]).toEqual(["failed", "Who sells: Bread."]);
  expect(one(`select count(*) from job_error_mails where job_id = 'free-page-failed' and error_name in ('${p.early}', '${p.late}');`)).toBe("1");
  expect([p.mails(p.early), p.mails(p.late)]).toEqual([[`${p.early}/asked`, p.early], [`${p.late}/asked`, p.late]]);
}, 30_000);

it("a website read again for a new visitor keeps the others asked until it was read, and then owes them its page", async () => {
  const domain = "unreadable-again.com", p = await asked(domain);
  const { readAhead } = await import("@/lib/free-page/write");
  const stillAsked = async () => expect((await p.standing(p.early)).kind).toBe("ask");
  during.push(stillAsked);
  await readAhead({ id: await visit(domain, "net-r"), domain });
  await stillAsked();
  opens.add(domain);
  during.push(stillAsked);
  await readAhead({ id: await visit(domain, "net-s"), domain });
  expect((await p.standing(p.early)).kind).toBe("writing");
  // The new visitor left without an address: the hourly job writes it for those who wait.
  expect((await p.due()).sort()).toEqual([p.early, p.late].sort());
  await deliver(p.early);
  expect([await p.page(p.early), await p.page(p.late)]).toEqual([`Who bakes for ${domain}?`, `Who bakes for ${domain}?`]);
  expect([p.mails(p.early).length, p.mails(p.late).length]).toEqual([2, 2]);
}, 30_000);

it("a run that broke off while an answer took the website's row leaves the others asked, with nothing bought again", async () => {
  const domain = "covered-broke-off.com", p = await asked(domain);
  await p.tell(p.early, "Cakes.");
  psql(["-v", "ON_ERROR_STOP=1", "-c", `update scans set free_page_state = null where domain = '${domain}' and first_page->>'sentence' is null and first_page is not null;`]);
  expect((await p.due()).sort()).toEqual([p.early, p.late].sort());
  await deliver(p.late);
  expect([(await p.standing(p.late)).kind, read.filter((website) => website === domain).length]).toEqual(["ask", 1]);
}, 30_000);

it("one person's two answers at the same moment leave the website its page row, and one of them is used", async () => {
  for (const round of [0, 1, 2, 3]) {
    const domain = `covered-twice-${round}.com`, p = await asked(domain);
    expect((await Promise.all([p.tell(p.early, "Cakes."), p.tell(p.early, "Cakes.")])).sort()).toEqual([false, true]);
    // Both visits, and the one copy in place for everyone else.
    expect(one(`select count(*) || ' / ' || count(*) filter (where free_page_state = 'writing' and first_page->>'sentence' is null) from scans where domain = '${domain}';`)).toBe("3 / 1");
    expect((await p.standing(p.late)).kind).toBe("ask");
  }
}, 30_000);

const takeDown = (domain: string) => psql(["-v", "ON_ERROR_STOP=1", "-c", `insert into domain_blocks (domain, note) values ('${domain}', 'asked in writing');`]);

it("a website that was removed has its page's link mailed to no one again", async () => {
  const [{ mailAgain }, { leadStore }] = await Promise.all([import("@/lib/free-page/deliver"), import("@/lib/mail/leads/store")]);
  const id = await lead("down-mail.com", "h1@example.com", "net-k");
  await deliver(id);
  const got = await leadStore().readLead(id);
  const again = async () => (await mailAgain((got.ok ? got.lead : null)!, new Date()), sendCalls.filter((mail) => (mail as unknown as { event: string }).event.startsWith(`${id}/again`)).length);
  expect(await again()).toBe(1);
  takeDown("down-mail.com");
  expect(await again()).toBe(1);
});

it("a website that was removed starts no checkout from its page", async () => {
  const { resolveOrigin } = await import("@/lib/account/checkout/origin");
  const scanId = await visit("down-pay.com", "net-l");
  const checkout = async () => (await resolveOrigin({ kind: "first-page", scanId, email: null, title: "Cakes" })).ok;
  expect(await checkout()).toBe(true);
  takeDown("down-pay.com");
  expect(await checkout()).toBe(false);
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

it("what a visitor gave goes when its time is over, with its account or on request, and nothing an account or someone else's request holds goes with it", async () => {
  const run = (sql: string) => psql(["-v", "ON_ERROR_STOP=1", "-c", sql]);
  const [{ forgetExpired }, { boxTrigger }, { purgeAccount }, report] = await Promise.all([import("@/lib/free-page/forget"), import("@/lib/ops/trigger"), import("@/lib/account/lifecycle"), import("@/lib/mail/leads/report")]);
  /** A website entered `age` ago, holding its page unless `state` is null, with what was read of it and the address given for it. */
  const entered = (domain: string, age: string, a: { email?: string; words?: string; state?: null; tier?: string } = {}): string => {
    const id = one(`insert into scans (domain, tier, status, ref, created_at, free_page_state, first_page) values ('${domain}', '${a.tier ?? "first_page"}', 'done', 'linkedin', now() - interval '${age}', ${a.state === null || a.tier !== undefined ? "null" : "'writing'"}, ${a.tier === undefined ? `'${JSON.stringify(a.words === undefined ? { rev: 1 } : { rev: 1, sentence: a.words })}'` : "null"}) returning id;`);
    run(`insert into fetches (scan_id, source, cache_key, policy_version, cost_cents, reserved_cents, payload) values ('${id}', 'vendor', 'k', 1, 1, 1, '{}');`);
    if (a.email !== undefined) run(`insert into leads (scan_id, email, domain) values ('${id}', '${a.email}', '${domain}');`);
    return id;
  };
  const account = (email: string, domain: string, from: string | null): string => {
    const user = one(`insert into users (email, plan_status) values ('${email}', 'active') returning id;`);
    run(`insert into sites (user_id, domain, provisioned_from_scan_id) values ('${user}', '${domain}', ${from === null ? "null" : `'${from}'`});`);
    return user;
  };
  const left = (ids: Record<string, string>): string[] => Object.keys(ids).filter((name) => one(`select count(*) from scans where id = '${ids[name]}';`) === "1");
  const leads = (like: string): string[] => psqlRows(`select email from leads where email like '${like}' order by email;`).map(([email]) => email!);

  const kept = {
    young: entered("t-young.com", "11 months", { email: "t-young@example.com" }),
    recent: entered("t-recent.com", "29 days"),
    bought: entered("t-bought.com", "2 years", { email: "t-bought@example.com" }),
    account: entered("t-account.com", "2 years", { email: "t-account@example.com" }),
    paying: entered("t-paying.com", "2 years", { email: "t-paying@example.com" }),
    paid: entered("t-paid.com", "2 years", { email: "t-paid@example.com" }),
    today: entered("t-today.com", "2 years", { email: "t-today@example.com", tier: "free" }),
    shared: entered("t-shared.com", "2 years", { email: "t-first@example.com" }),
    reader: entered("t-shared.com", "2 months", { email: "t-reader@example.com", state: null }),
    topic: entered("t-topic.com", "2 years", { email: "t-topic@example.com" }),
    report: entered("t-report.com", "2 years", { email: "t-report@example.com", tier: "free" }),
  };
  const gone = {
    alone: entered("t-alone.com", "31 days"),
    old: entered("t-old.com", "13 months", { email: "t-old@example.com" }),
    // Their own words were shared with nobody, so another request for the website keeps nothing of them.
    words: entered("t-shared.com", "13 months", { email: "t-words@example.com", words: "Bakery in Leeds." }),
  };
  run("update leads set first_page_state = 'sent', page_delivered_at = now() - interval '13 months' where email like 't-%' and email not in ('t-young@example.com', 't-today@example.com', 't-reader@example.com');");
  account("t-buyer@example.com", "t-bought.com", kept.bought);
  // The account's address as it was typed at checkout, on another website.
  account("T-Account@example.com", "t-elsewhere.com", null);
  run(`insert into opportunities (site_id, scan_id, type, family, target_query, target_ref, proposed_slug, fit_band, effort, evidence, acceptance, status) select id, '${kept.topic}', 'answer_page', 'write', 'q', 't-q', 't-q', 'winnable', 0.5, '{"family":"write"}', '{}', 'open' from sites where domain = 't-bought.com';
    insert into email_suppressions (email, cause) values ('t-old@example.com', 'opt_out');`);

  const checkouts = vi.spyOn(report, "readCheckouts").mockResolvedValue(null);
  const checkout = (scanId: string | null, status: "open" | "complete", email: string | null = null) => ({ scanId, email, status, createdAt: Date.now() - 60_000, endsAt: Date.now() + 23 * 3_600_000 });
  await expect(forgetExpired(new Date())).rejects.toThrow(/checkouts/);
  expect(left(gone)).toEqual(Object.keys(gone));
  checkouts.mockResolvedValue({ whole: true, list: [checkout(kept.paying, "open"), checkout(kept.paid, "complete")] });
  while (await forgetExpired(new Date()));
  expect([left(kept), left(gone)]).toEqual([Object.keys(kept), []]);
  expect(leads("t-%")).toEqual(["t-account@example.com", "t-bought@example.com", "t-paid@example.com", "t-paying@example.com", "t-reader@example.com", "t-today@example.com", "t-topic@example.com", "t-young@example.com"]);
  // How a page's first reader came is theirs, not the website's.
  expect(one(`select ref is null from scans where id = '${kept.shared}';`)).toBe("t");
  expect(one("select count(*) from email_suppressions where email = 't-old@example.com';")).toBe("1");

  const ask = async (email: string, confirm?: boolean) => (await boxTrigger({ authorization: "Bearer s", secret: "s", read: async () => JSON.stringify({ kind: "forget_person", email, confirm }), now: new Date(), send: async () => {} })).body;
  expect(await ask("T-Young@example.com")).toEqual({ kind: "forget_person", deleted: false, leads: 1, visits: 1, held: 0, checkoutUntil: null });
  expect(left(kept)).toEqual(Object.keys(kept));
  expect(await ask("t-bought@example.com", true)).toMatchObject({ leads: 0, visits: 0, held: 1 });
  expect(await ask("t-young@example.com", true)).toMatchObject({ deleted: true, leads: 1, visits: 1 });
  // The last reader's request goes, and the website's page with it.
  expect(await ask("t-reader@example.com", true)).toMatchObject({ leads: 1, visits: 2 });
  expect(left(kept)).toEqual(["recent", "bought", "account", "paying", "paid", "today", "topic", "report"]);
  expect(one("select count(*) from ops_events where read::text like '%t-%@example.com%' or code like '%@%';")).toBe("0");

  // While they may be paying a count says until when, and a confirmed call takes nothing.
  for (const list of [[checkout(kept.paying, "open")], [checkout(null, "complete", "T-Paying@example.com")]]) {
    checkouts.mockResolvedValue({ whole: true, list });
    expect(await ask("t-paying@example.com")).toMatchObject({ deleted: false, leads: 1, checkoutUntil: expect.any(String) });
    expect(await ask("t-paying@example.com", true)).toMatchObject({ error: "checkout_open", deleted: false });
  }
  expect(leads("t-paying%")).toHaveLength(1);
  checkouts.mockResolvedValue({ whole: true, list: [] });

  // A run that breaks off once the request is gone left no words, says no more than it did, and the night takes the rest.
  const broken = async (act: () => Promise<unknown>) => {
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => (init?.method === "DELETE" && /\/scans\?/.test(String(input)) ? Promise.resolve(new Response('{"message":"down"}', { status: 500 })) : loopbackFetch(input, init)));
    await act().finally(() => vi.stubGlobal("fetch", loopbackFetch));
  };
  const cut = entered("t-cut.com", "3 days", { email: "t-cut@example.com", words: "Plumber in Leeds." });
  await broken(async () => expect(await ask("t-cut@example.com", true)).toEqual({ error: "unavailable" }));
  expect([leads("t-cut%"), one(`select first_page is null and free_page_state is null from scans where id = '${cut}';`)]).toEqual([[], "t"]);
  expect(await ask("t-cut@example.com", true)).toMatchObject({ deleted: false, leads: 0, visits: 0 });
  const half = entered("t-half.com", "3 days", { email: "t-half@example.com", words: "Cafe in Leeds." }), holder = account("t-half@example.com", "t-half.com", half);
  await broken(() => expect(purgeAccount(holder)).rejects.toThrow());
  expect(one(`select first_page is null from scans where id = '${half}';`)).toBe("t");
  await purgeAccount(holder);
  while (await forgetExpired(new Date()));
  expect(left({ cut, half })).toEqual([]);

  // The account takes the visit it was bought from, whoever's address that was, and its own address's; another's request keeps its page.
  const mine = entered("t-mine.com", "3 days", { email: "t-before@example.com" }), other = entered("t-mine.com", "2 days", { email: "t-other@example.com", state: null });
  const also = entered("t-also.com", "3 days", { email: "t-mine@example.com" });
  await purgeAccount(account("t-mine@example.com", "t-mine.com", mine));
  expect(left({ mine, other, also })).toEqual(["mine", "other"]);
  expect(leads("t-%")).toEqual(["t-account@example.com", "t-bought@example.com", "t-other@example.com", "t-paid@example.com", "t-paying@example.com", "t-today@example.com", "t-topic@example.com"]);
}, 30_000);
