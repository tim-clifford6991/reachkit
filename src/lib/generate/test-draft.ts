// A test site's page for a date, written now by the real pipeline so its research is seen the same day. Temporary.
// The row is undated and marked `meta.test`, claims and rests no topic, and ends `skipped` from review: no screen, mail,
// veto clock or publish reads it, and the date's scheduled write still happens.
import { AsyncLocalStorage } from "node:async_hooks";
import { RESEARCH_COLLECT, RUN_MAX_C } from "@/lib/config/constants";
import type { Actor } from "@/lib/publish/types";

// What this test's own cost contexts have spent so far: a step adds its calls, and its result carries the total on.
const scope = new AsyncLocalStorage<{ cents: number }>();
const BY: Actor = { kind: "system", job: "draft/test" };

/** Whether the write running now is a test draft. */
export const inTest = (): boolean => scope.getStore() !== undefined;
export const testSpend = (): { cents: number } | undefined => scope.getStore();

type Step = <T>(name: string, body: () => Promise<T>) => Promise<T>;

/** One owner-sent test write: refused at 0¢ for a site not marked a test site or at a full day, else the date's page as a test draft, and one ops row of its own cost. */
export async function writeTestDraft(a: { siteId: string; publishDate: string; key: string; now: Date; step: Step }): Promise<{ outcome: string; draftId: string | null; step?: string }> {
  const { isTestSite, dayRefused } = await import("@/lib/scan/weekly/rerun");
  let cents = 0;
  const testing: Step = (name, body) => a.step(name, async () => { const own = { cents }; return { value: await scope.run(own, body), cents: own.cents }; }).then((done) => ((cents = done.cents), done.value));
  const ran = !(await isTestSite(a.siteId)) ? { outcome: "not_a_test_site", draftId: null } : (await a.step("ceiling", () => dayRefused(a.siteId, a.now, RUN_MAX_C.write))) ? { outcome: "spend_ceiling", draftId: null } : await write(a, testing);
  const { recordOpsEvent } = await import("@/lib/ops/events");
  await a.step("record", () => recordOpsEvent("draft_test", { key: a.key, publishDate: a.publishDate, ...ran, cents }, a.publishDate, a.siteId).then(() => null));
  return ran;
}

async function write(a: { siteId: string; publishDate: string; now: Date }, testing: Step): Promise<{ outcome: string; draftId: string | null; step?: string }> {
  const { decideDayPage, generateDayPage } = await import(".");
  const { askDayResearch } = await import("./research-queue");
  const day = { siteId: a.siteId, publishDate: a.publishDate, now: a.now };
  // As the date's run does, the week is titled first, so the page's own searches exist before its research is asked.
  await testing("titles", async () => (await import("@/lib/scan/weekly/titles")).titleWeek(a.siteId));
  const decided = await testing("select", () => decideDayPage(day));
  if (!decided.ok) return { outcome: decided.because, draftId: null };
  const research = { ...day, opportunityId: decided.opportunityId };
  let left = await testing("research-post", () => askDayResearch({ ...research, waitMs: RESEARCH_COLLECT.askMs }));
  for (let round = 1; left > 0 && round <= RESEARCH_COLLECT.rounds; round++) left = await testing(`research-collect-${round}`, () => askDayResearch({ ...research, waitMs: RESEARCH_COLLECT.stepMs }));
  if (left > 0) return { outcome: "research_pending", draftId: null };
  const wrote = await testing("write", () => generateDayPage({ ...day, opportunityId: decided.opportunityId }));
  // A write with no room left for its fix owes it, and makes it in its own step, as the date's run does.
  const written = !wrote.ok && wrote.because === "fix_owed" ? await testing("fix", async () => (await import("./fix-step")).fixOwedPage({ draftId: wrote.draftId, now: a.now, publishDate: a.publishDate })) : wrote;
  const draftId = "draftId" in written ? written.draftId : null;
  // A short pack reads as one, with the step that names what it lacked, never as a failed step.
  const step = "step" in written ? written.step : undefined;
  if (draftId === null) return { outcome: written.ok ? "in_review" : step?.startsWith("pack:") ? "pack:short" : written.because, draftId, ...(step === undefined ? {} : { step }) };
  return { outcome: await testing("end", () => end(draftId)), draftId };
}

/** A passing row goes through review to `skipped` and a stopped one through `needs_attention`, under the machine, moving no topic. */
async function end(draftId: string): Promise<string> {
  const [{ generateStore }, { transition }] = await Promise.all([import("./store"), import("@/lib/publish/machine")]);
  const row = await generateStore().draftById(draftId);
  if (row === null) return "no_draft";
  // A retried step finds the row already moved on, and ends it from there.
  const via = row.state === "generating" ? (row.hard_rules_passed === true ? "in_review" : "needs_attention") : row.state;
  if (via !== "in_review" && via !== "needs_attention") return via;
  const into = row.state === "generating" ? await transition(draftId, via, BY) : { ok: true as const };
  const ended = into.ok ? await transition(draftId, "skipped", BY, { reason: "test" }) : into;
  if (!ended.ok) throw new Error(`draft/test: ${draftId} not ended from ${row.state}: ${ended.refused}`);
  return via;
}
