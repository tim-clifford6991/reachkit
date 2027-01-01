// A repeated first-draft send and the draft tick's own send for that day share one event id, so the platform runs one draft;
// and a site's run has its topics judged where none is, before the write's first step.
import { expect, it, vi } from "vitest";
import { applyEnvFixture } from "../mail/env-fixture";
import { __setVendorTransportForTesting } from "../mail/resend-stub";
import { report, SCAN_ID, SITE_ID } from "../generate/fixtures";
import { toolUseMessage } from "../llm/fixtures";
import { memoryStore, newMemoryState } from "../opportunities/memory-store";
import { fakeDb, installSiteSpendRpc, installTransitionRpc } from "../publish/harness";
import { setBillingStore, setOpportunityStore } from "../stores";
import { payingStore } from "../account/billing/memory-store";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));
const { create } = vi.hoisted(() => ((process.env.RESEARCH_AGAIN_SITES = "acme.example"), { create: vi.fn() }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class { messages = { create }; } }));

applyEnvFixture();
const { client, sendSubjectEvents, subjectEvents } = await import("../../src/jobs/client");
const { dayEvent, draftGenerate } = await import("../../src/jobs/draft-generate");
const { alertFirstPages, missedDays, recordDraftDay, reopenDraftDay, startDay } = await import("../../src/lib/publish/daily");
const { dayEndingsBetween } = await import("../../src/lib/publish/daily/day-reason");
const { kickOffFirstDraft, weekEvent } = await import("../../src/jobs/weekly-refresh");

it("a repeated first-draft delivery is one event, the tick's own", async () => {
  const site = { siteId: "site-1", timeZone: "America/New_York", publishTime: "09:00", vetoHours: 24 };
  const first = dayEvent(site, { publishDate: "2026-09-07", hour: new Date("2026-09-06T12:00:00Z") });
  const sent: { id: string; name: string }[] = [];
  vi.spyOn(client, "send").mockImplementation((async (events: typeof sent) => {
    sent.push(...events);
    return { ids: [] };
  }) as never);

  await sendSubjectEvents("draft/generate", [first]);
  await sendSubjectEvents("draft/generate", [first]);
  const tick = subjectEvents("draft/generate", [dayEvent(site, { publishDate: "2026-09-07", hour: new Date("2026-09-07T12:00:00Z") })]);

  expect(sent).toHaveLength(2);
  expect(new Set([...sent, ...tick].map((event) => `${event.name} ${event.id}`)).size).toBe(1);
  const pending = ["13", "14"].map((h) => dayEvent(site, { publishDate: "2026-09-07", hour: new Date("2026-09-06T12:00:00Z"), pending: true }, new Date(`2026-09-06T${h}:00:00Z`)).key);
  expect(new Set([tick[0]!.id, ...pending]).size).toBe(3);
});

it("has the topics judged where none is before the day's page is written", async () => {
  const steps: string[] = [];
  const step = (async (name: string) => { steps.push(name); if (name === "hold") throw new Error("stop"); return null; }) as never;
  await expect(draftGenerate.perSubject!({ data: { siteId: "site-1", publishDate: "2026-11-29", hour: "2026-11-28T08:00:00Z" }, now: new Date("2026-11-28T08:03:00Z"), step })).rejects.toThrow("stop");
  expect(steps).toEqual(["notice", "topics", "hold", "day-failed"]);
});

it("the run that writes a first page still waited for finishes its steps, and no other site's", async () => {
  db.seed("sites", [{ id: "site-w", setup_step: "first_page_waiting" }, { id: "site-c", setup_step: "first_page_closed" }]);
  const answers: Record<string, unknown> = { select: { ok: false, because: "already_drafted" } };
  const step = (async (name: string, body: () => Promise<unknown>) => (name === "day" || name === "first-page-steps" ? body() : (answers[name] ?? null))) as never;
  for (const siteId of ["site-w", "site-c"]) await draftGenerate.perSubject!({ data: { siteId, publishDate: "2026-11-29", hour: "2026-11-28T08:00:00Z" }, now: new Date("2026-11-28T08:03:00Z"), step });
  expect(db.rows("sites").map((row) => row.setup_step)).toEqual(["first_page_finished", "first_page_closed"]);
});

it("a day whose page is written stays drafted, linked and alerted when the steps cannot be marked", async () => {
  const steps: string[] = [], answers: Record<string, unknown> = { select: { ok: false, because: "already_drafted" } };
  const step = (async (name: string, body: () => Promise<unknown>) => { steps.push(name); return name === "day" || name === "first-page-steps" ? body() : (answers[name] ?? null); }) as never;
  const clock = { timeZone: "UTC", publishTime: "09:00", vetoHours: 24 };
  db.unwritable.add("sites");
  const outcome = await draftGenerate.perSubject!({ data: { siteId: "site-u", publishDate: "2026-11-29", hour: "2026-11-28T08:00:00Z", ...clock }, now: new Date("2026-11-28T08:03:00Z"), step }).finally(() => db.unwritable.delete("sites"));
  expect([outcome.outcome, steps.slice(-6), db.rows("draft_days").filter((row) => row.site_id === "site-u").map((row) => row.outcome)]).toEqual(["ran", ["day", "prices", "links", "alert", "first-page-steps", "again-select"], ["drafted"]]);
});

it("a released week is sent again on the next hour's tick, and once within an hour", () => {
  const site = { siteId: "site-1", domain: "example.com", zone: "UTC", weekStart: "2026-12-14" };
  const ids = ["05:41", "05:58", "06:41"].map((at) => subjectEvents("weekly/refresh", [weekEvent(site, new Date(`2026-12-14T${at}:00Z`))])[0]!.id);
  expect(ids[1]).toBe(ids[0]);
  expect(ids[2]).not.toBe(ids[0]);
});

it("a day whose run failed, or whose write was cut off, is sent once more and never a third time", async () => {
  const hour = new Date("2026-12-14T08:00:00Z"), day = { siteId: "site-9", publishDate: "2026-12-15", hour };
  const ended = (at: Date) => recordDraftDay({ siteId: day.siteId, publishDate: day.publishDate, outcome: "failed", reason: "Error", at });
  const again = [{ ...day, again: true, rewrite: "retry" }];
  await ended(hour);
  expect(await missedDays([day])).toEqual(again);
  await reopenDraftDay(day.siteId, day.publishDate);
  expect(await missedDays([day])).toEqual(again);
  await ended(new Date("2026-12-14T09:07:31Z"));
  expect(await missedDays([day])).toEqual([]);
  await reopenDraftDay(day.siteId, day.publishDate);
  expect(await missedDays([day])).toEqual([]);
});

it("the day the free page leaves no whole window for is no missed day, and the next one is", async () => {
  db.seed("drafts", [{ id: "d1", site_id: "site-8", scheduled_for: "2026-12-14", state: "in_review", meta: { free_page: true, next_from: "2026-12-16" } }]);
  const day = (publishDate: string) => ({ siteId: "site-8", publishDate, hour: new Date("2026-12-14T08:00:00Z") });
  expect((await missedDays([day("2026-12-15"), day("2026-12-16")])).map((missed) => missed.publishDate)).toEqual(["2026-12-16"]);
  expect([await startDay("site-8", "2026-12-15"), await startDay("site-8", "2026-12-16")]).toEqual(["no_whole_window", null]);
  // The day it leaves free is told from that date alone; a day a due hour recorded keeps its own ending.
  await recordDraftDay({ siteId: "site-8", publishDate: "2026-12-17", outcome: "failed", reason: "Error", at: new Date("2026-12-16T08:00:00Z") });
  expect([...(await dayEndingsBetween("site-8", "2026-12-01", "2026-12-31"))]).toEqual([["2026-12-15", "after-first"], ["2026-12-17", "fault"]]);
});

it("a first draft's window opens when its review does, not when its job began, and a retried review keeps it", async () => {
  const opened: Date[] = [], done = new Map<string, unknown>();
  vi.doMock("@/lib/generate", () => ({ decideDayPage: async () => ({ ok: true, opportunityId: "o1", stored: true }), generateDayPage: async () => ({ ok: true, draftId: "d1" }), stopPage: async () => undefined }));
  vi.doMock("@/lib/publish/attempt/window", () => ({ enterReview: async (a: { at: Date }) => (opened.push(a.at), { kind: "entered", told: true }), publishDueAt: async () => null }));
  let read = new Date("2026-12-14T08:14:00Z"), cut = true;
  const step = (async (name: string, body: () => Promise<unknown>) => {
    if (name === "review" && cut) throw new Error((cut = false, read = new Date("2026-12-14T09:14:00Z"), "cut off"));
    if (!done.has(name)) done.set(name, await body());
    return done.get(name);
  }) as never;
  const { generateDraft } = await import("../../src/jobs/engine");
  const run = () => generateDraft({ siteId: "site-7", publishDate: "2026-12-15", now: new Date("2026-12-14T08:00:00Z"), clock: () => read, waits: false, step });
  await expect(run()).rejects.toThrow("cut off");
  expect(await run()).toEqual({ done: true });
  expect(opened).toEqual([new Date("2026-12-14T08:14:00Z")]);
  vi.doUnmock("@/lib/generate");
  vi.doUnmock("@/lib/publish/attempt/window");
});

it.each([
  ["joined the day before", "2026-12-13T10:00:00Z", "2026-12-13T10:20:00Z", "2026-12-14", ["2026-12-13"]],
  ["whose page was written across midnight", "2026-12-13T23:30:00Z", "2026-12-13T23:50:00Z", "2026-12-15", ["2026-12-13", "2026-12-14"]],
  ["finished setup days after joining", "2026-12-11T10:00:00Z", "2026-12-13T10:20:00Z", "2026-12-14", ["2026-12-11", "2026-12-12", "2026-12-13"]],
  ["connected days later", "2026-12-10T10:00:00Z", "2026-12-10T10:20:00Z", "2026-12-14", ["2026-12-10"]],
])("the setup days of a customer who %s", async (name, created_at, setup_completed_at, scheduled_for, days) => {
  const site_id = `site ${name}`, next_from = `2026-12-${Number(scheduled_for.slice(-2)) + 1}`;
  db.seed("sites", [{ id: site_id, created_at, setup_completed_at, timezone: "UTC" }]);
  db.seed("drafts", [{ id: `draft ${name}`, site_id, scheduled_for, state: "in_review", meta: { next_from } }]);
  // The joining day's own record of a website not connected is setup; a later day's record keeps its words.
  for (const publishDate of name === "connected days later" ? ["2026-12-10", "2026-12-11"] : []) await recordDraftDay({ siteId: site_id, publishDate, outcome: "no_page", reason: "waiting_for_address", at: new Date(created_at) });
  expect([...(await dayEndingsBetween(site_id, "2026-12-01", "2026-12-31"))]).toEqual([...days.map((day) => [day, "setup-day"]), ...(name === "connected days later" ? [["2026-12-11", "not-connected"]] : [])]);
});

it.each([
  ["whose page was written in time", { state: "in_review", day: "drafted", said: null }],
  ["whose pass failed", { status: "failed", said: "the first check failed" }],
  ["whose pass still runs", { status: "running", setup_stage: "scoring", said: "still running" }],
  ["whose day's cap was reached", { state: "skipped", day: "no_page", reason: "generate:no_room;ceiling:site", said: "a spending limit was reached" }],
  ["who waits for their own address", { day: "no_page", reason: "waiting_for_address", said: null }],
  ["who is the test customer", { status: "failed", domain: "rk-0123456789abcdef.test", said: null }],
  ["who set up an hour ago", { status: "running", setup: "2026-12-14T09:30:00Z", said: null }],
])("the owner hears once of a customer %s, or not at all", async (_name, a: { said: string | null; state?: string; day?: string; reason?: string; status?: string; setup_stage?: string; domain?: string; setup?: string }) => {
  const mails: string[] = [], site_id = "site-f";
  __setVendorTransportForTesting(async (payload) => (mails.push(payload), { status: 200, headers: {}, body: JSON.stringify({ id: "v" }) }));
  db.reset();
  db.seed("sites", [{ id: site_id, domain: a.domain ?? "bakery.example", is_test: false, setup_stage: a.setup_stage ?? null, setup_completed_at: a.setup ?? "2026-12-14T08:00:00Z" }]);
  db.seed("scans", [{ id: "p", site_id, tier: "deep", status: a.status ?? "done", stopped_reason: null }]);
  db.seed("drafts", a.state === undefined ? [] : [{ id: "d", site_id, state: a.state, transitions: [] }]);
  db.seed("draft_days", a.day === undefined ? [] : [{ site_id, outcome: a.day, reason: a.reason ?? null }]);
  for (const hour of ["10", "11"]) await alertFirstPages([site_id], new Date(`2026-12-14T${hour}:07:00Z`));
  __setVendorTransportForTesting(null);
  expect(mails.map((mail) => mail.includes(a.said!))).toEqual(a.said === null ? [] : [true]);
});

/** A site with one live page and a committed day, and the duplicate check's answers in turn; with none left it names no page. */
async function dayBesideLive(topics: readonly string[]) {
  const said: ("repeat" | "cut_off")[] = [], asked: string[] = [], at = new Date("2026-12-14T08:00:00Z"), date = "2026-12-15";
  create.mockReset().mockImplementation(async (request: { messages: { content: string }[] }) => {
    const { asked: mine, topics: shown } = JSON.parse(request.messages[0]!.content) as { asked: { search: string }; topics: { i: number; live?: true }[] }, next = said.shift();
    asked.push(mine.search);
    const answer = toolUseMessage({ same: next === "repeat" ? shown.find((one) => one.live)!.i : null }, 900, 30, "topic-same-question");
    return next === "cut_off" ? { ...answer, stop_reason: "max_tokens" } : answer;
  });
  const row = (id: string, target_query: string, over: object = {}) => ({ id, site_id: SITE_ID, scan_id: "scan", type: "keyword_page", family: "write", target_query, target_ref: id, title: null, volume: null, evidence: { family: "write", query: target_query, volume: { kind: "unmeasured", reason: "no_data", at: at.toISOString() }, fitFact: null }, acceptance: { form: "top20", query: target_query }, fit_band: "reach", status: "open", business_fit: 3, cluster_key: id, absorbed_queries: [], ready: true, unready_reason: null, created_at: at.toISOString(), ...over }) as never;
  const { readOpportunity } = await import("../../src/lib/opportunities/row");
  const state = newMemoryState({ now: at, rows: topics.map((search, n) => row(`t${n}`, search, { plan_place: n, planned_for: n === 0 ? date : null })) });
  state.livePages = [{ url: "https://acme.example/live", title: "The live page", publishedAt: at, row: readOpportunity(row("live", "client reporting", { status: "done" })) }];
  const store = memoryStore(state);
  setOpportunityStore(store);
  setBillingStore(payingStore());
  db.reset();
  installTransitionRpc(db);
  installSiteSpendRpc(db);
  db.rpcs.set("fetches_spend_since", () => 0);
  db.seed("sites", [{ id: SITE_ID, user_id: "u1", domain: "acme.example", timezone: "UTC", publish_time: "09:00", veto_hours: 24, publishing_enabled: true, do_not_claim: [] }]);
  db.seed("destinations", [{ id: "dest", site_id: SITE_ID, kind: "hosted", health: "ok", deleted_at: null }]);
  db.seed("scans", [{ id: SCAN_ID, site_id: SITE_ID, report: report(), created_at: at.toISOString() }]);
  const { decideDayPage } = await import("../../src/lib/generate");
  return { said, asked, at, date, state, store, decide: () => decideDayPage({ siteId: SITE_ID, publishDate: date, now: at }) };
}

it("a topic whose duplicate check is cut off twice gives the day to the next, each asked alone though a pass read it, and a day with no answer says so", async () => {
  const { said, asked, state, decide } = await dayBesideLive(["fix a dripping tap", "sewer line inspection"]);
  said.push("cut_off", "cut_off", "cut_off", "cut_off");
  expect(await decide()).toEqual({ ok: false, because: "unread" });
  asked.length = 0;
  said.push("cut_off", "cut_off");
  expect([await decide(), asked, "asked" in (state.rows[0]!.evidence as object)]).toEqual([{ ok: true, opportunityId: "t1" }, ["fix a dripping tap", "fix a dripping tap", "sewer line inspection"], false]);
});

it("a waiting page a live page has since answered is ended before its publish time and its date decided once more for another topic; unread, it waits", async () => {
  const { said, asked, at, date, state, store, decide } = await dayBesideLive(["fix a dripping tap", "sewer line inspection"]), later = new Date("2026-12-14T11:00:00Z"), publishAt = new Date("2026-12-15T09:00:00Z");
  const { settleRepeats } = await import("../../src/jobs/engine"), { dueApprovals } = await import("../../src/lib/publish/attempt/window"), { listHash } = await import("../../src/lib/generate/claims/hash");
  const page = (id: string, opportunity_id: string) => ({ id, site_id: SITE_ID, opportunity_id, state: "in_review", title: "A page", body_md: "Words.", scheduled_for: date, veto_deadline: publishAt.toISOString(), told: { pair: {} }, transitions: [], meta: {}, claim_check: { state: "passed", listHash: listHash([]), at: at.toISOString() }, hard_rules_passed: true });
  db.seed("drafts", [page("d0", "t0")]);
  Object.assign(state.rows[0]!, { status: "queued" });
  await recordDraftDay({ siteId: SITE_ID, publishDate: date, outcome: "drafted", reason: null, at });
  const waiting = db.rows("drafts")[0]!, settled = async () => (await settleRepeats([SITE_ID], later)).map((one) => one.ok && one.value), missed = async () => (await missedDays([{ siteId: SITE_ID, publishDate: date, hour: at }])).length;
  // The live pages cannot be read: nothing goes out, and nothing is ended.
  setOpportunityStore({ ...store, refreshPages: () => Promise.reject(new Error("timeout")) });
  expect([await settled(), (await dueApprovals(publishAt)).map((due) => due.held), waiting.state, waiting.scheduled_for]).toEqual([[{ degraded: "repeat:unread" }], ["live_unread"], "in_review", date]);
  setOpportunityStore(store);
  // Its customer's own words, and the free page they read, are theirs.
  for (const meta of [{ first_edited_at: "2026-12-14T09:00:00Z" }, { free_page: true }]) expect([(waiting.meta = meta, await settled()), asked]).toEqual([[], []]);
  waiting.meta = {};
  said.push("cut_off", "cut_off");
  expect([await settled(), waiting.state, await missed()]).toEqual([[{ degraded: "repeat:unread" }], "in_review", 0]);
  said.push("repeat");
  expect([await settled(), await settled(), waiting.state, (waiting.transitions as { reason: string }[]).at(-1)!.reason, waiting.scheduled_for, await missed()]).toEqual([[{ done: true }], [], "skipped", "repeats_live_page", null, 1]);
  expect(await decide()).toMatchObject({ ok: true, opportunityId: "t1" });
  db.rows("drafts").push(page("d1", "t1"));
  await recordDraftDay({ siteId: SITE_ID, publishDate: date, outcome: "drafted", reason: null, at: later });
  const asks = asked.length;
  expect([await settled(), await missed(), (await dueApprovals(publishAt)).map((due) => [due.draftId, due.held]), asked.length - asks]).toEqual([[], 0, [["d1", undefined]], 0]);
  setOpportunityStore(null);
  setBillingStore(null);
});

it("a waiting page on research from before the present rules is ended by the tick and its date sent again for the same topic, never too near its publish time, approved, sent again before, or of a site not named", async () => {
  const { state, date, decide } = await dayBesideLive(["fix a dripping tap", "sewer line inspection"]), due = new Date("2026-12-14T09:00:00Z");
  state.livePages = [];
  const tick = async (now: string, over: object = {}, decidedAt = due, domain = "acme.example") => {
    Object.assign(state.rows[0]!, { status: "queued" });
    Object.assign(db.rows("sites")[0]!, { domain });
    db.seed("drafts", [{ id: "d0", site_id: SITE_ID, opportunity_id: "t0", state: "in_review", title: "A page", body_md: "Words.", scheduled_for: date, transitions: [], meta: { pack: { version: 1, type: "how_to", facts: [], claims: [], builtAt: "2026-12-14T09:10:00.000Z" } }, ...over }]);
    await recordDraftDay({ siteId: SITE_ID, publishDate: date, outcome: "drafted", reason: null, at: decidedAt });
    const sent: string[] = [];
    await draftGenerate.run({ data: {}, now: new Date(now), send: async (events: readonly { key: string }[]) => void sent.push(...events.map((event) => event.key)) } as never);
    return [db.rows("drafts")[0]!.state, state.rows[0]!.status, sent];
  };
  const early = "2026-12-15T05:03:00Z", left = ["in_review", "queued", []];
  expect([await tick("2026-12-15T08:03:00Z"), await tick(early, { state: "approved" }), await tick(early, {}, new Date("2026-12-14T11:03:00Z")), await tick(early, {}, due, "bakery.example")]).toEqual([left, ["approved", "queued", []], left, left]);
  // A page stored as documentation counts as the type its topic has now.
  const stored = { meta: { pack: { version: 1, type: "documentation", facts: [], claims: [], builtAt: "2026-12-14T09:10:00.000Z" } } };
  for (const over of [{}, stored]) expect(await tick(early, over)).toEqual(["skipped", "open", [`draft:${SITE_ID}:${date}:again:retry`]]);
  expect([db.rows("drafts")[0]!.scheduled_for, await decide()]).toEqual([null, { ok: true, opportunityId: "t0" }]);
  setOpportunityStore(null);
  setBillingStore(null);
});

it("a new site whose first judgement gave no answer has its topics judged before its first page is chosen", async () => {
  const { state, at, date } = await dayBesideLive(["fix a dripping tap"]), asked: string[] = [], steps: string[] = [];
  Object.assign(state, { livePages: [], report: report() });
  Object.assign(state.rows[0]!, { business_fit: null, ready: false, unready_reason: "not_assessed", plan_place: null, planned_for: null });
  create.mockReset().mockImplementation(async () => (asked.push("topics"), toolUseMessage({ order: [0], pages: [], repeats: [], not_ours: [], missing: [] }, 900, 300, "topic-judge")));
  let chosen: unknown;
  const step = (async (name: string, body: () => Promise<unknown>) => {
    steps.push(name);
    if (name === "first-draft-day") return { publishDate: date, now: at.toISOString() };
    const answer = JSON.parse(JSON.stringify((await body()) ?? null)) as unknown;
    if (name === "first-draft-select") throw (chosen = answer, new Error("stop"));
    return answer;
  }) as never;
  await kickOffFirstDraft({ siteId: SITE_ID, step });
  expect([asked, chosen]).toMatchObject([["topics"], { ok: true, opportunityId: "t0" }]);
  expect(steps.slice(0, 3)).toEqual(["first-draft-day", "first-draft-topics", "first-draft-topics-store"]);
});

it("the setting takes domains only", async () => {
  for (const sites of ["all", "", "bakery.example,", "https://bakery.example"]) { vi.resetModules(); vi.stubEnv("RESEARCH_AGAIN_SITES", sites); await expect(import("../../src/lib/config/env")).rejects.toThrow("RESEARCH_AGAIN_SITES"); }
  vi.unstubAllEnvs();
  vi.resetModules();
});

it("one live article on old research that Google does not hold is researched again a day, fewest sources first, twice at most, none of a type that uses no research, and a stop keeps its topic", async () => {
  const { state, store, at } = await dayBesideLive([]), { nextArticle, settleArticle } = await import("../../src/lib/generate/research-again");
  const live = state.livePages![0]!, url = (id: string) => `https://acme.example/${id}`, day = (n: number) => new Date(at.getTime() + n * 86_400_000);
  const ids = ["older", "between", "uncounted", "indexed", "shown", "unread", "edited", "fresh", "offering"];
  state.rows = ids.map((id) => ({ ...(live.row as object), id, site_id: SITE_ID, scan_id: "scan", family: "write", type: "keyword_page", target_query: id, target_ref: id, title: id, evidence: { family: "write", query: id }, acceptance: { form: "top20", query: id }, status: "queued", absorbed_queries: [], created_at: at.toISOString() }) as never);
  state.livePages = ids.map((id) => ({ ...live, url: url(id), topicId: id, held: id === "edited" ? "edited" as const : null, researchedAt: id === "fresh" ? "2027-01-02T00:00:00.000Z" : id === "between" ? "2027-01-01T08:08:00.000Z" : id === "uncounted" ? "2026-12-03T00:00:00.000Z" : "2026-11-01T00:00:00.000Z", ...(id === "uncounted" ? {} : { sources: id === "between" ? 1 : 4 }), ...(id === "unread" ? {} : { reading: { google: { impressions: id === "shown" ? 3 : 0, indexed: id === "indexed" } } as never }) }));
  db.seed("drafts", ids.map((id) => ({ id: `d-${id}`, site_id: SITE_ID, opportunity_id: id, state: "published", title: `The ${id} page`, body_md: "x", meta: { contentType: id === "offering" ? "offering" : id === "between" ? "documentation" : "how_to" }, transitions: [] })));
  db.seed("publications", ids.map((id) => ({ id: `p-${id}`, site_id: SITE_ID, draft_id: `d-${id}`, live_url: url(id), published_at: at.toISOString(), unpublished_at: null })));
  const next = (n: number, open = ["acme.example"]) => nextArticle(SITE_ID, day(n), open);
  expect([await next(0, []), await next(0, ["bakery.example"]), db.rows("ops_events")]).toEqual([null, null, []]);
  const first = await next(0);
  expect([first, await next(0)]).toEqual([{ live: { opportunityId: "uncounted", url: url("uncounted"), from: "d-uncounted", title: "The uncounted page", type: "how_to" }, day: "2026-12-14", tries: 1 }, null]);
  // Cut off, it has one more try; then the fewest sources, which a written page or weak sources ends for good.
  expect([(await next(1))?.tries, (await next(2))?.live]).toMatchObject([2, { opportunityId: "between", type: "qa" }]);
  await settleArticle(SITE_ID, { live: { ...first!.live, opportunityId: "between", url: url("between") }, day: "2026-12-16", tries: 1 }, "step_failed:pack", null);
  expect((await next(3))?.live.opportunityId).toBe("older");
  expect(db.rows("ops_events").map((row) => JSON.parse(row.read as string).outcome)).toEqual(["started", "no_strong_sources", "started"]);
  // A day without room for a new page after it begins none.
  db.rows("ops_events").length = 0;
  db.seed("fetches", [{ id: "f", scan_id: SCAN_ID, cost_cents: 100, created_at: day(4).toISOString() }]);
  expect(await next(4)).toBeNull();
  // The customer's stop of the new version leaves the live page's topic as it was.
  const { transition } = await import("../../src/lib/publish/machine");
  db.seed("drafts", [{ id: "again", site_id: SITE_ID, opportunity_id: "older", state: "in_review", scheduled_for: null, meta: { correction: { at: url("older"), from: "d-older", research: true } }, transitions: [] }]);
  expect([await transition("again", "skipped", { kind: "customer", userId: "u1" }), (await store.byId("older"))?.status]).toEqual([{ ok: true, state: "skipped" }, "queued"]);
  setOpportunityStore(null);
  setBillingStore(null);
});
