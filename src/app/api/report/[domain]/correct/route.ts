// src/app/api/report/[domain]/correct/route.ts — BUILD §6.7 — the transport adapter over
// the one market correction (§6.7 step 5).
//
// A thin adapter and nothing more: it parses the address segment and one
// body field, asks the market module whether a correction is on offer,
// asks the state machine what a submission does to the stored state, and —
// only where that advances — starts one re-measurement inside the scan it
// corrects. It holds no state table, no threshold, no allowance arithmetic
// and no SQL of its own, and it decides nothing about availability.
//
// **Nothing is spent by a refusal this route makes.** Where the offer is
// closed, the state machine is never asked to advance anything; where the
// run cannot start at all — the kill switch, or no pipeline registered —
// the machine is asked with `refused_before_run`, which returns the
// current state unchanged, and neither of the reader's two attempts is
// used. The two refusal vocabularies are kept apart on the wire as they
// are in the machine: a correction already under way answers
// `already_running`, one already spent answers `already_used`, and the two
// are never collapsed into one key.
//
// **The re-measurement is issue #25's `runScan`**, reached through the seam
// `@/lib/scan/correction` declares. It re-measures inside the scan it
// corrects, under no second spend ceiling, but it counts against the
// visitor's network bounds as a free scan does, and its row carries the
// visitor's network so the next scan counts it too.
//
// This route returns handles, never sentences: every key below is turned
// into a written line by the copy registry, on the surface that renders it.
// It is wrapped in `adapter()` (BUILD §11's convention as code), so it
// emits the one request line every API route emits and a thrown error —
// a database failure reading the report, a vendor payload from inside the
// re-measurement — answers `unavailable` rather than reaching a body.
import { adapter } from "../../../_adapter";
import { startPipeline } from "../../../_start-pipeline";
import { killSwitchEngaged } from "@/jobs/kill-switch";
import type { PressRefusal } from "@/app/(public)/scan/[domain]/_address/refusal";
import { rerunRefusalOf } from "@/app/(public)/scan/refused/no-report";
import { correctionOffer } from "@/lib/market/coherence/offer";
import { nextCorrectionState } from "@/lib/market/coherence/state";
import { advanceCorrectionState, correctionRunner, freeCorrectionLeftRunning, readCorrectionFacts } from "@/lib/scan/correction";
// Side-effect import: the scan pipeline registers itself as the correction
// runner at its own module load (`registerCorrectionRunner`, issue #25).
// Route modules are separate entry points, so without this line nothing is
// registered in this one's graph and every correction would refuse with
// `scanning_unavailable` — a refusal that would be untrue.
import "@/lib/scan/run";
import { parseDomain, type DomainProblem } from "@/lib/scan/domain";
import { networkKeyOf } from "@/lib/scan/admission";
import { runningFreeScanOf } from "@/lib/scan/stuck";
import { CATEGORY_MAX } from "@/lib/scan/stages";

/** Every way a submission can be turned down, as one flat vocabulary.
 *  `used`/`exhausted` are the offer's terminal reasons and
 *  `already_used` is the machine's refusal of a submission against one of
 *  them: both say the attempts are gone, and both are kept because they
 *  are reached at different moments and REQ-094 c5 binds each outcome to
 *  its own written line. */
export type CorrectionRefusal =
  | "used"
  | "exhausted"
  | "in_progress"
  | "report_too_old"
  | "domain_removed"
  | "already_running"
  /** A free scan of the domain is measuring it now; the correction is still unused. */
  | "scan_running"
  | "already_used"
  | "no_current_report"
  | "scanning_unavailable";

export type CorrectReportResponse =
  | { ok: true; scanId: string }
  | { ok: false; problem: DomainProblem }
  | { ok: false; refused: CorrectionRefusal }
  /** One of the visitor's free bounds holds, or the day's: which one, and how long. */
  | { ok: false; refused: "limited"; limit: PressRefusal };

const REFUSAL_STATUS: Readonly<Record<CorrectionRefusal, number>> = {
  used: 409,
  exhausted: 409,
  in_progress: 409,
  report_too_old: 409,
  domain_removed: 410,
  already_running: 409,
  scan_running: 409,
  already_used: 409,
  no_current_report: 404,
  scanning_unavailable: 503,
};

function refuse(refused: CorrectionRefusal): Response {
  log({ outcome: "refused", refused });
  return Response.json({ ok: false, refused } satisfies CorrectReportResponse, {
    status: REFUSAL_STATUS[refused],
  });
}

/** One body field, the corrected category: one line no longer than the stored category's cap,
 *  otherwise opaque, since no list of categories exists for this route to check against. */
async function readCategory(request: Request): Promise<string | null> {
  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || !("category" in parsed)) return null;
  const category = (parsed as { category: unknown }).category;
  const fits = typeof category === "string" && category.length <= CATEGORY_MAX && !/[\r\n]/.test(category);
  return fits && category.trim().length > 0 ? category : null;
}

const ROUTE_ID = "POST /api/report/{domain}/correct";

async function handle(
  request: Request,
  { params }: { params: Promise<{ domain: string }> }
): Promise<Response> {
  const requestStartedAt = Date.now();
  const { domain: segment } = await params;

  const parsed = parseDomain(segment);
  if (!parsed.ok) {
    log({ outcome: "malformed_domain" });
    return Response.json({ ok: false, problem: parsed.problem } satisfies CorrectReportResponse, { status: 422 });
  }

  const category = await readCategory(request);
  if (category === null) {
    log({ outcome: "malformed_body" });
    return Response.json({ error: "malformed request body" }, { status: 400 });
  }

  const report = await readCorrectionFacts(parsed.domain);
  if (report === null) return refuse("no_current_report");

  // The offer first: where it is closed, the state machine is not asked at
  // all and nothing downstream is reached.
  const offer = correctionOffer({ report, now: new Date() });
  if (!offer.offered) return refuse(offer.because);

  const advanced = nextCorrectionState({ current: report.correctionState, event: "submitted" });
  if ("refused" in advanced) return refuse(advanced.refused);

  // Free scanning switched off, or no pipeline to run the re-measurement:
  // refused before it ran, so neither attempt is used and the control
  // still stands. The machine is asked with the event that says exactly
  // that, and its answer — the current state, unchanged — is what is left
  // stored.
  const runner = correctionRunner();
  if (killSwitchEngaged() || runner === null) {
    nextCorrectionState({ current: report.correctionState, event: "refused_before_run" });
    return refuse("scanning_unavailable");
  }
  const network = networkKeyOf(request.headers);
  const limit = await rerunRefusalOf(network);
  if (limit !== null) {
    log({ outcome: "refused", refused: "limited", limit: limit.reason });
    return Response.json({ ok: false, refused: "limited", limit } satisfies CorrectReportResponse, { status: 429 });
  }

  // A free scan of this domain is measuring it now: refused before the state advances, so neither attempt is used.
  if (await runningFreeScanOf(parsed.domain)) return refuse("scan_running");

  // Two submissions racing for one report resolve here, in Postgres: the
  // loser is told a correction is already under way, which is true.
  const won = await advanceCorrectionState({
    scanId: report.scanId,
    from: report.correctionState,
    to: advanced.next,
  });
  if (!won) return refuse("already_running");

  // The seam answers once the rerun's row exists and the pass has started
  // (#786). The id goes back at once so the report can follow the stages;
  // the pass itself is handed to `startPipeline`, as every free pass is.
  const run = await runner({ domain: parsed.domain, tier: "free", correctionOf: report.scanId, category, network });
  // A free scan claimed the domain between the check above and the rerun's row: the state goes back, so no correction is left running for good.
  if (run === null) {
    await advanceCorrectionState({ scanId: report.scanId, from: advanced.next, to: report.correctionState });
    return refuse("scan_running");
  }
  // A pass that ended with no report frees the report it was correcting, so its one retry is offered rather than a run that is over.
  startPipeline(run.scanId, requestStartedAt, () => run.finished, () => freeCorrectionLeftRunning(report.scanId));
  log({ outcome: "accepted", scanId: run.scanId, as: offer.as });
  return Response.json({ ok: true, scanId: run.scanId } satisfies CorrectReportResponse, { status: 200 });
}

export const POST = adapter(ROUTE_ID, handle);

/** The platform's bound on this invocation, which now carries the rerun
 *  past the response. The same literal `POST /api/scan` declares, for the
 *  same reason: Next reads it out of the source at build time. */
export const maxDuration = 60;

/** What became of the correction — a different fact from the request line
 *  `adapter()` emits, which says only that a request was answered. The scan
 *  id and the outcome, never the submitted category and never a payload. */
function log(fields: Record<string, unknown>): void {
  console.log(JSON.stringify({ event: "report_correction", ...fields }));
}
