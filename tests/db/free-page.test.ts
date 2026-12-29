// The free first page on the real schema: what is paid once is paid once, and no one is shown what another person gave.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { FirstPageInput, FirstPageResult } from "@/lib/first-page";
import { applyEnvFixture } from "../mail/env-fixture";
import { sendCalls, sendMock } from "../mail/leads/send-mock";
import { applyMigrations, loopbackFetch, psql, psqlRows, resetSchema, REST_URL, SERVICE_ROLE_KEY, reloadRestSchema } from "./substrate";

applyEnvFixture();
process.env.SUPABASE_URL = REST_URL;
process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE_ROLE_KEY;

/** `told`: each answer a run was given, with the row it paid on. `read`: each run on a website alone. `opens`: websites that did not load before and do now. */
const { written, told, read, opens, during, jar } = vi.hoisted(() => ({ jar: new Map<string, string>(), written: [] as string[], told: [] as string[][], read: [] as string[], opens: new Set<string>(), during: [] as (() => Promise<unknown>)[] }));
vi.mock("@/lib/mail/send", () => sendMock());
vi.mock("next/headers", async () => (await import("../journeys/harness")).nextHeaders(jar));
vi.mock("@/lib/egress", async (original) => ({ ...(await original<object>()), resolvesInDns: async (host: string) => !["only-www.com", "nowhere.com", "www.nowhere.com"].includes(host), publicRecordOf: async () => ({ kind: "none" }) }));
vi.mock("@/lib/first-page", () => ({
  firstPage: async (a: FirstPageInput): Promise<FirstPageResult> => {
    if (a.sentence !== undefined) told.push([a.scanId, a.sentence]);
    else if (a.upTo === "page") read.push(a.website);
    if (a.sentence?.startsWith("Nothing")) return { kind: "failed", reason: "stopped_by_check", why: "", retry: "no", cents: 9 };
    await during.pop()?.();
    if (opens.has(a.website) && a.upTo === "read") return (await a.save({ version: 1 }), { kind: "read", pages: 3 });
    if (a.sentence === undefined && a.website.startsWith("covered")) return (await a.save({ version: 1, site: "read" }), { kind: "failed", reason: "no_question", why: "", retry: "no", cents: 19 });
    if (a.website.startsWith("covered")) expect(a.saved).toMatchObject({ site: "read" });
    if (a.sentence === undefined && a.website.startsWith("unreadable") && !opens.has(a.website)) return { kind: "failed", reason: "site_unreadable", why: "", retry: "no", cents: 0 };
    if (a.upTo === "question") return { kind: "question", question: "Best?", nextQuestions: ["Other?"], options: ["Best?", "Other?"], business: {} as never, cents: 5 };
    if (a.pick !== undefined) told.push([a.scanId, a.pick]);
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
const run = (sql: string) => psql(["-v", "ON_ERROR_STOP=1", "-c", sql]);

beforeAll(async () => {
  resetSchema();
  // Supabase's own default, so a delete reaches every table as it does in production.
  psql(["-v", "ON_ERROR_STOP=1", "-c", "alter default privileges in schema public grant all on tables to service_role;"]);
  applyMigrations();
  reloadRestSchema();
  vi.stubGlobal("fetch", loopbackFetch);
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
  for (const id of [first, second]) await deliver(id);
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
  const read = await leadStore().readLead(mine), row = read.ok ? read.lead! : null;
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

const takeDown = (domain: string) => run(`insert into domain_blocks (domain, note) values ('${domain}', 'asked in writing');`);

it("an address that asks again gets its page's link: the whole mail once a day, or after an opt-out the page alone once a week", async () => {
  const [{ mailAgain }, { leadStore }, { giveEmail }] = await Promise.all([import("@/lib/free-page/deliver"), import("@/lib/mail/leads/store"), import("@/lib/free-page/visit")]);
  const id = await lead("opted-mail.com", "h2@example.com", "net-k2");
  await deliver(id);
  const asks = async () => giveEmail({ visitId: await visit("other-mail.com", "net-k2"), typed: "h2@example.com", network: "net-k2" as never });
  expect(await asks()).toMatchObject({ kind: "mailbox", again: { id } });
  const askAgain = async (inDays: number) => {
    const held = await leadStore().readLead(id);
    await mailAgain((held.ok ? held.lead : null)!, new Date(Date.now() + inDays * 86_400_000));
    return sendCalls.filter((mail) => (mail as unknown as { event: string }).event.startsWith(`${id}/again`)) as unknown as { to: string; reason: string; optOut?: { oneClickHref: string }; blocks: { block: string; text?: string }[] }[];
  };
  const blocks = (mail: { blocks: { block: string; text?: string }[] }) => mail.blocks.map((each) => each.text ?? each.block);

  const [whole] = await askAgain(0);
  expect(whole).toMatchObject({ to: "h2@example.com", reason: "flow.mail.reason.plain", optOut: { oneClickHref: expect.any(String) } });
  expect(blocks(whole!)).toEqual(expect.arrayContaining(["flow.mail.page.offer", "offer.guarantee.title"]));

  expect(await leadStore().addSuppression("h2@example.com")).toMatchObject({ ok: true });
  expect(await asks()).toMatchObject({ kind: "mailbox", again: { id } });
  const [, alone] = await askAgain(1);
  expect(alone).toMatchObject({ to: "h2@example.com", reason: "flow.mail.reason.plain" });
  expect(alone).not.toHaveProperty("optOut");
  expect(blocks(alone!)).toEqual(["flow.page.title", "pageBody", "action"]);
  expect(await askAgain(2)).toHaveLength(2);
  expect(await askAgain(7.9)).toHaveLength(2);
  expect(await askAgain(8.1)).toHaveLength(3);
  expect(await leadStore().isSuppressed("h2@example.com")).toEqual({ ok: true, suppressed: true });
});

it("a removed website gets no page, no link again and no checkout, and costs nothing; another one does, and once allowed again it does", async () => {
  const [{ mailAgain }, { leadStore }, { resolveOrigin }] = await Promise.all([import("@/lib/free-page/deliver"), import("@/lib/mail/leads/store"), import("@/lib/account/checkout/origin")]);
  const had = await lead("down-mail.com", "h1@example.com", "net-k"), scanId = await visit("down-pay.com", "net-l");
  await deliver(had);
  const got = await leadStore().readLead(had), again = async () => (await mailAgain((got.ok ? got.lead : null)!, new Date()), sendCalls.filter((mail) => (mail as unknown as { event: string }).event.startsWith(`${had}/again`)).length);
  const checkout = async () => (await resolveOrigin({ kind: "first-page", scanId, email: null, title: "Cakes" })).ok;
  expect([await again(), await checkout()]).toEqual([1, true]);
  const waiting = await visit("down-ask.com", "net-q"), id = await lead("down-ask.com", "h3@example.com", "net-q");
  for (const domain of ["down-mail.com", "down-pay.com", "down-ask.com"]) takeDown(domain);
  expect([await again(), await checkout()]).toEqual([1, false]);
  await expect(visit("www.down-ask.com", "net-q")).rejects.toThrow("none");
  expect(await give(waiting, "h4@example.com", "net-q")).toEqual({ kind: "refused", because: "none" });
  for (const each of [id, await lead("not-down.com", "h5@example.com", "net-q")]) await deliver(each);
  expect(written.filter((website) => ["down-ask.com", "not-down.com"].includes(website))).toEqual(["not-down.com"]);
  const allow = () => run("delete from domain_blocks where domain = 'down-ask.com';");
  allow();
  const next = await lead("down-ask.com", "h3@example.com", "net-q"), other = await lead("down-ask.com", "h4@example.com", "net-q");
  during.push(async () => takeDown("down-ask.com"));
  await deliver(next);
  allow();
  const last = await lead("down-ask.com", "h3@example.com", "net-q"), mailed = () => sendCalls.map((mail) => (mail as unknown as { event: string }).event).filter((event) => [id, next, other, last].includes(event));
  expect([written.filter((website) => website === "down-ask.com").length, mailed()]).toEqual([1, []]);
  await deliver(last);
  expect([written.filter((website) => website === "down-ask.com").length, mailed()]).toEqual([1, [last, other]]);
}, 30_000);

/** One payment, from the Start its `scanId` names or from Pricing, by the address typed at Stripe. */
const pay = async (email: string, scanId?: string) => {
  const [{ newStripeDouble, stripeDouble }, { addAuthUser, fakeIdentityAuth, newFakeAuth, signedInCookie }, { setIdentityAuth, setStripe }, { provisionFromPayment }] = await Promise.all([import("../account/stripe-double"), import("../account/identity/fake-auth"), import("../stores"), import("@/lib/account/provisioning/provision")]);
  const auth = newFakeAuth(), vendor = newStripeDouble(), id = `cs_live_${email}`;
  setIdentityAuth({ ...fakeIdentityAuth(auth), ensureUser: async (to: string) => ({ ok: true, userId: addAuthUser(auth, { id: crypto.randomUUID(), email: to }).id }) } as never);
  vendor.sessions.set(id, { id, status: "complete", livemode: true, created: Date.now() / 1000, customer: `cus_${email}`, subscription: null, customer_details: { email }, metadata: scanId === undefined ? { originKind: "pricing" } : { originKind: "first-page", scanId } } as never);
  setStripe(stripeDouble(vendor));
  const { siteId, userId } = await provisionFromPayment(id);
  psql(["-v", "ON_ERROR_STOP=1", "-c", `update users set paid_through = now() + interval '1 month' where id = '${userId}';`]);
  jar.set(...(signedInCookie(auth, userId!).split("=") as [string, string]));
  return siteId!;
};
const saveSetup = async (siteId: string, domain: string) => (await import("@/app/(account)/setup/_setup/store")).liveSetupStore().commitSetup({ siteId, submission: { domain, timezone: null }, hostname: `blog.${domain}` });
const bought = async (siteId: string) => (await (await import("@/lib/free-page/live")).boughtPage(siteId))?.page.question ?? null;
const link = async (leadId: string) => (await import("@/app/(public)/first-page/[leadId]/state")).resolveFirstPage(leadId);
const signedOut = async <T>(read: () => Promise<T>): Promise<T> => {
  const held = [...jar];
  jar.clear();
  return read().finally(() => held.forEach(([name, value]) => jar.set(name, value)));
};

it("paid from Pricing with the address the page was mailed to, the site brings that page and its link tells its signed-in customer what happens next", async () => {
  const id = await lead("brought.com", "k1@example.com", "net-m");
  await deliver(id);
  const site = await pay("K1@example.com"), live = await import("@/lib/free-page/live"), connect = async () => live.pageToCome(site, await live.boughtPage(site));
  expect([one(`select domain from sites where id = '${site}';`), await bought(site), (await link(id))?.kind]).toEqual(["brought.com", "Who bakes for brought.com?", "setup"]);
  expect(await signedOut(() => link(id))).toEqual({ kind: "taken", domain: "brought.com" });
  await saveSetup(site, "brought.com");
  psql(["-v", "ON_ERROR_STOP=1", "-c", `update sites set setup_completed_at = now() where id = '${site}';`]);
  expect([await link(id), await connect()]).toEqual([{ kind: "waits", domain: "brought.com", title: "Cakes from brought.com", at: null }, { title: "Cakes from brought.com", first: false }]);
  expect(await signedOut(() => link(id))).toEqual({ kind: "taken", domain: "brought.com" });
  // Stopped by its customer, it is promised no more; with the plan ended, the link leads to sign-in.
  await (await import("@/lib/free-page/live")).owedTopic(site, new Date());
  for (const ended of ["status = 'done'", "status = 'open', stopped = true"]) expect([run(`update opportunities set ${ended} where site_id = '${site}';`), await connect()][1]).toBeNull();
  expect((await link(id))?.kind).toBe("yours");
  psql(["-v", "ON_ERROR_STOP=1", "-c", "update users set plan_status = 'canceled', paid_through = now() - interval '1 day' where email = 'K1@example.com' or email = 'k1@example.com';"]);
  expect((await link(id))?.kind).toBe("taken");
}, 30_000);

it("paid with another address, the website named at setup brings its page, and no one else's page of it is sold", async () => {
  const id = await lead("named.com", "l1@example.com", "net-n");
  await deliver(id);
  const scanId = one(`select scan_id from leads where id = '${id}';`), report = one("insert into scans (domain, tier, status) values ('named.com', 'free', 'done') returning id;");
  const { resolveOrigin } = await import("@/lib/account/checkout/origin");
  const said = (start: Awaited<ReturnType<typeof resolveOrigin>>) => start.ok || start.reason;
  const starts = async () => [said(await resolveOrigin({ kind: "first-page", scanId, email: null, title: "Cakes" })), said(await resolveOrigin({ kind: "report", scanId: report }))];
  expect(await starts()).toEqual([true, true]);
  const site = await pay("l2@example.com");
  expect([one(`select domain is null from sites where id = '${site}';`), await bought(site)]).toEqual(["t", null]);
  (await import("../stores")).setSiteLocaleStore(null);
  await saveSetup(site, "named.com");
  expect([await bought(site), one(`select country || ' ' || category from sites where id = '${site}';`)]).toEqual(["Who bakes for named.com?", "GB bakery"]);
  // Whoever asked for the page first learns no more than a stranger does, and a second customer is brought nothing of it.
  expect([await signedOut(() => link(id)), await starts()]).toEqual([{ kind: "taken", domain: "named.com" }, ["sold", "sold"]]);
  // A page still owed there is neither bought nor mailed.
  const late = one(`insert into leads (scan_id, email, domain, first_page_state) values ((select id from scans where domain = 'named.com' and id <> '${scanId}' and tier = 'first_page' limit 1), 'l3@example.com', 'named.com', 'pending') returning id;`), mails = sendCalls.length;
  await deliver(late);
  expect([sendCalls.length - mails, one(`select first_page_state from leads where id = '${late}';`)]).toEqual([0, "abandoned"]);
  const second = await pay("l1@example.com");
  expect([one(`select domain is null from sites where id = '${second}';`), await bought(second), await link(id)]).toEqual(["t", null, { kind: "taken", domain: "named.com" }]);
}, 30_000);

it("a page the owner makes for a contact is written from the question picked, opens by its link alone, mails nobody and ends after 30 days", async () => {
  const [{ enterWebsite }, { OWNERS }, { askOwnersPage, ownersLink, ownersPages, runOwnersPage }, { resolveFirstPage }, { forgetExpired }] = await Promise.all([import("@/lib/free-page/visit"), import("@/lib/free-page/store"), import("@/lib/free-page/owners"), import("@/app/(public)/first-page/[leadId]/state"), import("@/lib/free-page/forget")]);
  const mails = sendCalls.length, leads = one("select count(*) from leads;"), bought = () => written.filter((website) => website === "contact.com").length;
  const answer = await enterWebsite({ typed: "contact.com", network: null, ref: "linkedin", cameFrom: OWNERS });
  const id = answer.kind === "visit" ? answer.visitId : "", ask = (question: string | null) => askOwnersPage(id, question, new Date());
  const mine = async () => (await ownersPages(new Date())).find((page) => page.id === id);
  expect(await ask(null)).toBe("question");
  await runOwnersPage(id, "question", new Date());
  expect(await mine()).toMatchObject({ state: "choose", choices: ["Best?", "Other?"], ref: "linkedin" });
  expect([await ask("Not offered?"), bought(), await resolveFirstPage(id)]).toEqual(["moved", 0, null]);
  expect(await ask("Other?")).toBe("page");
  await Promise.all([runOwnersPage(id, "page", new Date()), runOwnersPage(id, "page", new Date())]);
  expect([bought(), told.filter(([scan]) => scan === id)]).toEqual([1, [[id, "Other?"]]]);
  expect(await resolveFirstPage(id)).toMatchObject({ kind: "flow", email: null, standing: { kind: "page" } });
  expect(await mine()).toMatchObject({ state: "ready", openedAt: null, paid: false });
  // A visitor's own visit is no link, and the page of a contact is no lead of theirs.
  expect(await ownersLink(await visit("contact.com", "net-owner"))).toBeNull();
  expect([sendCalls.length, one("select count(*) from leads;")]).toEqual([mails, leads]);
  // A second link to the same website reads the page of the first, which outlives its own time for it.
  const second = await enterWebsite({ typed: "contact.com", network: null, ref: "x", cameFrom: OWNERS });
  run(`update scans set created_at = now() - interval '31 days' where id = '${id}';`);
  while (await forgetExpired(new Date()));
  expect([await resolveFirstPage(id), await resolveFirstPage(second.kind === "visit" ? second.visitId : "")]).toMatchObject([null, { kind: "flow" }]);
  run("delete from scans where domain = 'contact.com';");
});

it("a page from a person's own words is brought by that person alone", async () => {
  const domain = "covered-brought.com", p = await asked(domain);
  await p.tell(p.early, "Cakes.");
  await deliver(p.early);
  const stranger = await pay("m9@example.com");
  await saveSetup(stranger, domain);
  expect(await bought(stranger)).toBeNull();
  psql(["-v", "ON_ERROR_STOP=1", "-c", `update sites set domain = 'elsewhere.com' where id = '${stranger}';`]);
  expect(await bought(await pay(`1@${domain}`))).toBe("Who sells: Cakes.");
}, 30_000);

it.each([["from Pricing", false], ["from its own Start", true]] as const)("a page made from typed words and paid %s goes live by itself only where it was bought", async (_from, own) => {
  const domain = `covered-press-${own}.com`, p = await asked(domain);
  await p.tell(p.early, "Cakes.");
  await deliver(p.early);
  const site = await pay(`1@${domain}`, own ? (await p.row(p.early)).scan_id : undefined);
  expect(await link(p.early)).toEqual({ kind: "setup", domain, first: own });
  await saveSetup(site, domain);
  const [{ owedTopic }, { enterReview, dueApprovals }, { firstPageToCome }] = await Promise.all([import("@/lib/free-page/live"), import("@/lib/publish/attempt/window"), import("@/lib/publish/publishable/first")]);
  const drafts = () => psqlRows(`select state, scheduled_for is null, title from drafts where site_id = '${site}';`), title = `Cakes from ${domain}`;
  expect((await owedTopic(site, new Date())) !== null).toBe(own);
  if (own) return expect(drafts()).toEqual([]);
  // It waits on no day, however often the day's topic is asked for, so the site's first day is still the next page's.
  expect([await owedTopic(site, new Date()), drafts(), await firstPageToCome(site)]).toEqual([null, [["needs_attention", "t", title]], true]);
  const draftId = one(`select id from drafts where site_id = '${site}';`), later = new Date(Date.now() + 90 * 86_400_000);
  expect((await dueApprovals(later)).map((due) => due.draftId)).not.toContain(draftId);
  expect(await enterReview({ draftId, at: new Date() })).toMatchObject({ kind: "not_entered" });
  expect(await enterReview({ draftId, at: new Date(), by: { kind: "customer", userId: one(`select user_id from sites where id = '${site}';`) } })).toMatchObject({ kind: "entered" });
  expect(drafts()).toEqual([["in_review", "f", title]]);
}, 30_000);

it("the page a buyer read is their site's first draft once, as stored", async () => {
  const { boughtPage, owedTopic, draftOwed, pageToCome } = await import("@/lib/free-page/live");
  const user = one("insert into users (email, plan_status, paid_through) values ('anna@example.com', 'active', now() + interval '1 year') returning id;");
  const site = one(`insert into sites (user_id, domain, timezone, provisioned_from_scan_id) values ('${user}', 'bakery.com', 'Europe/London', (select scan_id from leads where email = 'anna@example.com')) returning id;`);
  const topic = (await owedTopic(site, new Date()))!;
  const asked = { siteId: site, opportunity: { id: topic, targetQuery: "Who bakes for bakery.com?" }, publishDate: "2027-01-04" };
  const draft = await draftOwed(asked);
  expect(one(`select title || ' / ' || body_md || ' / ' || state || ' / ' || hard_rules_passed from drafts where id = '${draft}';`)).toBe("Cakes from bakery.com / We bake. / generating / true");
  expect([await owedTopic(site, new Date()), await draftOwed(asked), await pageToCome(site, await boughtPage(site))]).toEqual([null, null, { title: "Cakes from bakery.com", first: true }]);
  // The run that made it died before review, and the hourly check ended the draft: the page is owed again.
  psql(["-v", "ON_ERROR_STOP=1", "-c", `update drafts set state = 'skipped', scheduled_for = null, transitions = '[{"from": "generating", "to": "skipped", "reason": "step_failed:interrupted"}]' where id = '${draft}'; update opportunities set status = 'open' where id = '${topic}';`]);
  expect(await owedTopic(site, new Date())).toBe(topic);
  expect(written.filter((website) => website === "bakery.com")).toHaveLength(1);
});

it("a website corrected before its address was live takes the address along and leaves nothing of the wrong one waiting", async () => {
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
  const [{ forgetExpired }, { boxTrigger }, { purgeAccount }, report, { setIdentityAuth }] = await Promise.all([import("@/lib/free-page/forget"), import("@/lib/ops/trigger"), import("@/lib/account/lifecycle"), import("@/lib/mail/leads/report"), import("../stores")]);
  // What a public report rests on is still there when it is stored.
  const stored: string[] = [], scans = await import("@/lib/scan/store");
  vi.spyOn(scans, "storePublicReportAsRead").mockImplementation(async (domain) => void stored.push(`${domain} ${one(`select count(*) from fetches where scan_id in (select id from scans where domain = '${domain}');`)}`));
  setIdentityAuth({ deleteUser: async () => ({ ok: true }) } as never);
  /** A website entered `age` ago, holding its page unless `state` is null, with what was read of it and the address given for it. */
  const entered = (domain: string, age: string, a: { email?: string; words?: string; state?: null; tier?: string } = {}): string => {
    const id = one(`insert into scans (domain, tier, status, ref, created_at, free_page_state, first_page) values ('${domain}', '${a.tier ?? "first_page"}', 'done', 'linkedin', now() - interval '${age}', ${a.state === null || a.tier !== undefined ? "null" : "'writing'"}, ${a.tier === undefined ? `'${JSON.stringify(a.words === undefined ? { rev: 1 } : { rev: 1, sentence: a.words })}'` : "null"}) returning id;`);
    run(`insert into fetches (scan_id, source, cache_key, policy_version, cost_cents, reserved_cents, payload) values ('${id}', 'vendor', 'k', 1, 1, 1, '{}');${a.email === undefined ? "" : ` insert into leads (scan_id, email, domain) values ('${id}', '${a.email}', '${domain}');`}`);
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
    // The page a customer's site reads, on the visit of someone who asked for it before them.
    page: entered("t-brought.com", "2 years", { email: "t-visitor@example.com" }),
    site: entered("t-brought.com", "13 months", { state: null }),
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
  const owner = account("t-owner@example.com", "t-brought.com", kept.site);
  // The account's address as it was typed at checkout, on another website.
  account("T-Account@example.com", "t-elsewhere.com", null);
  run(`insert into opportunities (site_id, scan_id, type, family, target_query, target_ref, proposed_slug, fit_band, effort, evidence, acceptance, status) select id, '${kept.topic}', 'answer_page', 'write', 'q', 't-q', 't-q', 'winnable', 0.5, '{"family":"write"}', '{}', 'open' from sites where domain = 't-bought.com';
    insert into email_suppressions (email, cause) values ('t-old@example.com', 'opt_out');`);

  const checkouts = vi.spyOn(report, "readCheckouts").mockResolvedValue(null), checkout = (scanId: string | null, status: "open" | "complete", email: string | null = null) => ({ scanId, email, status, createdAt: Date.now() - 60_000, endsAt: Date.now() + 23 * 3_600_000 });
  await expect(forgetExpired(new Date())).rejects.toThrow(/checkouts/);
  expect(left(gone)).toEqual(Object.keys(gone));
  checkouts.mockResolvedValue({ whole: true, list: [checkout(kept.paying, "open"), checkout(kept.paid, "complete")] });
  while (await forgetExpired(new Date()));
  expect([left(kept), left(gone), stored.includes("t-old.com 1")]).toEqual([Object.keys(kept), [], true]);
  expect(leads("t-%")).toEqual(["t-account@example.com", "t-bought@example.com", "t-paid@example.com", "t-paying@example.com", "t-reader@example.com", "t-today@example.com", "t-topic@example.com", "t-young@example.com"]);
  // The page is still whole for its customer, and another visitor's request for that website goes without it.
  const guest = entered("t-brought.com", "3 days", { email: "t-guest@example.com", state: null }), whole = () => one(`select first_page is not null and free_page_state is not null from scans where id = '${kept.page}';`);
  // How a page's first reader came is theirs, not the website's.
  expect(one(`select ref is null from scans where id = '${kept.shared}';`)).toBe("t");
  expect(one("select count(*) from email_suppressions where email = 't-old@example.com';")).toBe("1");

  const ask = async (email: string, confirm?: boolean) => (await boxTrigger({ authorization: "Bearer s", secret: "s", read: async () => JSON.stringify({ kind: "forget_person", email, confirm }), now: new Date(), send: async () => {} })).body;
  expect([await ask("T-Young@example.com"), left(kept)]).toEqual([{ kind: "forget_person", deleted: false, leads: 1, visits: 1, held: 0, checkoutUntil: null }, Object.keys(kept)]);
  expect([whole(), await ask("t-guest@example.com", true), left({ guest }), whole()]).toMatchObject(["t", { deleted: true, leads: 1, visits: 1 }, [], "t"]);
  expect(await ask("t-owner@example.com", true)).toMatchObject({ deleted: false, leads: 0, visits: 0 });
  expect(await ask("t-bought@example.com", true)).toMatchObject({ leads: 0, visits: 0, held: 1 });
  expect(await ask("t-young@example.com", true)).toMatchObject({ deleted: true, leads: 1, visits: 1 });
  // The last reader's request goes, and the website's page with it.
  expect(await ask("t-reader@example.com", true)).toMatchObject({ leads: 1, visits: 2 });
  expect(left(kept)).toEqual(["recent", "bought", "account", "paying", "paid", "today", "page", "site", "topic", "report"]);
  expect(one("select count(*) from ops_events where read::text like '%t-%@example.com%' or code like '%@%';")).toBe("0");

  // Paying, or about to: a count says until when, a confirmed call takes nothing.
  for (const list of [[checkout(kept.paying, "open")], [checkout(null, "complete", "T-Paying@example.com")]]) {
    checkouts.mockResolvedValue({ whole: true, list });
    expect(await ask("t-paying@example.com")).toMatchObject({ deleted: false, leads: 1, checkoutUntil: expect.any(String) });
    expect([await ask("t-paying@example.com", true), leads("t-paying%")]).toMatchObject([{ error: "checkout_open", deleted: false }, ["t-paying@example.com"]]);
  }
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
  // It waited without a date; the first night gave it one, and a year after that it goes.
  run("update leads set dropped_at = dropped_at - interval '13 months' where email = 't-today@example.com';");
  while (await forgetExpired(new Date()));
  expect(left({ cut, half })).toEqual([]);

  // The account takes the visit it was bought from, whoever's address that was, and its own address's; another's request keeps its page.
  const mine = entered("t-mine.com", "3 days", { email: "t-before@example.com" }), other = entered("t-mine.com", "2 days", { email: "t-other@example.com", state: null }), also = entered("t-also.com", "3 days", { email: "t-mine@example.com" });
  await purgeAccount(account("t-mine@example.com", "t-mine.com", mine));
  expect(left({ mine, other, also, ...kept })).toEqual(expect.arrayContaining(["mine", "other", "page", "site"]));
  await purgeAccount(owner);
  expect(left({ also, page: kept.page, site: kept.site })).toEqual([]);
  expect(leads("t-%")).toEqual(["t-account@example.com", "t-bought@example.com", "t-other@example.com", "t-topic@example.com"]);
}, 30_000);
