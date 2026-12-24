// §5 — the rivals setup offers, sought on the server.
//
// `POST /api/setup/rivals` asks here whenever the founder gives an address
// or states a market. The report is read from the domain, never taken from
// the browser. Setup buys no conclusion of its own: on the market the free
// report inferred, that report's rivals arrive already chosen, and the first
// pass is the one conclusion (owner, 2026-12-20). Any other card is offered
// the rivals the site names and `competitors_domain`, spent under the `DEEP`
// cap against the deep pass's own `scans` row, which this claims when setup
// accepts the address (owner ruling, 2026-09-16), and counted in its
// `cost_cents`. The pass adopts that row later. The kill switch refuses the
// call.
//
// **Every missing fact settles to a written state.** No site, a finished
// setup, an address that is not a domain, a claim that could not be
// written, a vendor that failed or ran past `TIMING.suggestCeilingS` — each
// answers "none found" and the founder types their own; only a market
// nobody has stated answers "waiting on the market". Nothing here can leave
// the card seeking.
import type { Measured } from "@/lib/measure/measured";
import type { Spend } from "@/lib/market/rivals/suggest";
import type { ReportFacts, SetupState } from "@/lib/market/setup/state";

/** What the card settles on: candidates (possibly none), or `null` where
 *  nothing was sought — no market is known (REQ-026 c10), or the screen
 *  read would have needed a paid call it cannot make. */
export type SettledRivals = readonly string[] | null;

/** `suggestRivals`'s three arms, as the card reads them. `not_attempted`
 *  is the one arm that sought nothing; a bound reached or a vendor failure
 *  is settled like an empty answer, as `suggest.ts` documents. */
export function settledRivals(answer: Measured<string[]>): SettledRivals {
  if (answer.kind === "unmeasured") return answer.reason === "not_attempted" ? null : [];
  return answer.value;
}

/** What the route answers (§5): the rivals, and whether they arrive chosen
 *  rather than offered to pick from. */
export interface SeekAnswer {
  candidates: SettledRivals;
  chosen: boolean;
}

/** The rivals the step holds for this card. Only the free report's own, on
 *  the market it inferred, arrive chosen (SPEC §5); they cost nothing, so a
 *  caller with no spend still reads them. */
export async function rivalsFor(a: {
  siteId: string;
  state: SetupState;
  report: ReportFacts | null;
  spend: Spend | null;
  at: Date;
}): Promise<SeekAnswer> {
  const [{ suggestRivals }, { siteLocale }] = await Promise.all([
    import("@/lib/market/rivals/suggest"),
    import("@/lib/locale/site"),
  ]);
  const answer = await suggestRivals(a.spend, { state: a.state, report: a.report, at: a.at, locale: await siteLocale(a.siteId) });
  return { candidates: settledRivals(answer), chosen: a.state.market.state === "inferred" && (a.report?.rivals.length ?? 0) > 0 };
}

/**
 * The suggestions for the address and market the founder has on screen.
 *
 * `category` is the market they stated, or `null` for the one the report
 * behind `domain` infers — which this reads, so an inferred card is only
 * ever settled from the report for that address (REQ-021 c12).
 */
export async function seekRivals(a: {
  userId: string;
  domain: string;
  category: string | null;
  at: Date;
}): Promise<SeekAnswer> {
  const unsought = (candidates: SettledRivals): SeekAnswer => ({ candidates, chosen: false });
  try {
    const { setupStore } = await import("./provider");
    const progress = await setupStore().readProgress(a.userId);
    // Setup is where the deep pass is claimed, and a finished setup's pass
    // has already run: nothing is claimed or spent for it, nor for an account without access.
    const { hasActiveAccess } = await import("@/lib/account/billing");
    if (progress.complete || !(await hasActiveAccess(progress.siteId))) return unsought([]);

    const { registrableDomain } = await import("@/lib/market/rivals/domains");
    const domain = registrableDomain(a.domain);
    if (domain === null) return unsought([]);

    const { initialSetupState, onMarketStated } = await import(
      "@/lib/market/setup/state"
    );
    const { readReportFor } = await import("./provider");
    const report = await readReportFor(domain);
    const category = a.category?.trim() ?? "";
    const given = initialSetupState({ domain, report });
    const state = category === "" ? given : onMarketStated(given, category);

    const scanId = await claimFor({ siteId: progress.siteId, domain });
    const spend: Spend =
      scanId === null
        ? () => Promise.reject(new Error("no claimed row to spend against"))
        : async (body) => {
            const [{ withCostContext }, { FREE_SCAN_POLICY_VERSION }] = await Promise.all([
              import("@/lib/costs"),
              import("@/lib/scan/ceilings"),
            ]);
            // `rollUp: "add"`: the row is the pass's, so what it already carries counts against the cap.
            return withCostContext(
              { scanId, cap: "DEEP", policyVersion: FREE_SCAN_POLICY_VERSION, rollUp: "add" },
              body
            );
          };

    return await rivalsFor({ siteId: progress.siteId, state, report, spend, at: a.at });
  } catch (error) {
    logUnsought(error);
    return unsought([]);
  }
}

/** The claim, or `null` where it could not be written. An inferred market
 *  needs no row, so a failed claim costs only the stated path's call. */
async function claimFor(a: { siteId: string; domain: string }): Promise<string | null> {
  try {
    const { claimOnboardingPass } = await import("@/lib/scan/run");
    return await claimOnboardingPass(a);
  } catch (error) {
    logUnsought(error);
    return null;
  }
}

function logUnsought(error: unknown): void {
  console.log(
    JSON.stringify({
      event: "rival_suggestion_unsought",
      because: error instanceof Error ? error.message : String(error),
    })
  );
}
