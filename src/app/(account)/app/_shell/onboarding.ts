// SPEC §5 — onboarding in the background.
//
// Finishing setup lands the founder in `/app` while the deep pass and the
// first draft run as a job. The shell's side panel says which step is under
// way until the pass releases them, and then — for a pass whose market was
// too small, or that did not complete — the founder's reason in its place.
//
// `onboardingPanel` is pure: the pass's progress and its release notice in,
// one state out. `readOnboarding` is the one request-cached read behind it;
// the same `passProgressFor` read `GET /api/setup/progress` answers from,
// which is what the panel polls once it is on screen.
import { cache } from "react";
import type { CopyKey } from "@/lib/presentation/copy";
import type { DeepPassProgress, OnboardingStage } from "@/lib/scan/deep/progress";
import type { PassEnd } from "@/lib/scan/deep/pass-end";
import { requireSetUpAccount } from "../_session/account";
import { spare } from "../_session/demo";
import { readWeeks } from "./provider";

export type OnboardingState =
  | {
      kind: "running";
      stage: OnboardingStage;
      /** When the current step began, where the pass recorded it (the panel says when the step
       * started). */
      since: string | null;
      /** The pass is over, its week planned; only the first page is still to come. */
      waiting?: true;
      /** A pass measured again after release, not the onboarding pass. */
      remeasure: boolean;
    }
  /** How the founder's newest pass ended, for a short while after it did — done, failed with its
   * reason, or stopped with its cause — so the panel never just goes blank. */
  | { kind: "ended"; end: PassEnd }
  | { kind: "notice"; key: CopyKey }
  | { kind: "none" };

/** The first pass, where it is the one running: a re-check after release is not. */
export function firstPassOf(state: OnboardingState): Extract<OnboardingState, { kind: "running" }> | null {
  return state.kind === "running" && !state.remeasure ? state : null;
}

/** The release notices the panel states in place of the stage: the founder
 *  is owed a reason their app is empty. A pass that fell short in places is
 *  the Overview's to mark section by section, not the panel's. */
const PANEL_NOTICES: readonly CopyKey[] = Object.freeze([
  "setup.release.market-too-small",
  "setup.release.measuring",
  "setup.release.incomplete",
]);

export function onboardingPanel(a: {
  progress: DeepPassProgress;
  /** `releaseNotice()`'s answer. Its type is not
   *  imported, so this screen's module graph stays off the report reader. */
  notice: { readonly key: CopyKey } | null;
  /** Before the first weekly pass. Once a week is counted the onboarding
   *  pass is not the measurement the app stands on, and its notice is not
   *  this panel's to repeat. */
  weekZero: boolean;
}): OnboardingState {
  if (a.progress.running) {
    // `enteredAt` holds the scan's six handles only; the first draft's own
    // stage has no recorded instant, so it states no time.
    const since = (a.progress.enteredAt as Readonly<Record<string, string | undefined>>)[a.progress.stage] ?? null;
    return { kind: "running", stage: a.progress.stage, since, remeasure: a.progress.remeasure === true, ...(a.progress.waiting ? { waiting: true } : {}) };
  }
  if (a.weekZero && a.notice !== null && PANEL_NOTICES.includes(a.notice.key)) {
    return { kind: "notice", key: a.notice.key };
  }
  return { kind: "none" };
}

/** Whether the panel is saying nothing of the founder's market — nothing at all, or only how the
 * last pass ended — so a screen may state the market's reason itself. */
function quietPanel(state: OnboardingState): boolean {
  return state.kind === "none" || state.kind === "ended";
}

/**
 * The release notice Overview states: what the panel is not already saying. Nothing while the pass
 * runs, and nothing the panel shows. A market too small is told in any week — a weekly pass can
 * record it too, and its sentence says Monday measures again; the others speak of the *first*
 * measurement, so only in week zero.
 */
export function overviewNotice(a: {
  onboarding: OnboardingState;
  notice: { readonly key: CopyKey } | null;
  weekZero: boolean;
}): CopyKey | null {
  if (!quietPanel(a.onboarding) || a.notice === null) return null;
  if (a.weekZero || a.notice.key === "setup.release.market-too-small") return a.notice.key;
  return null;
}

const OF_THE_FIRST: readonly CopyKey[] = ["setup.release.incomplete", "setup.release.unmeasured"];

/** `releaseNotice()` for the signed-in account, once per request — the panel
 *  and Overview read the same answer. */
export const readReleaseNotice = cache(async function readReleaseNotice(): Promise<{ readonly key: CopyKey } | null> {
  const account = await requireSetUpAccount();
  // Imported at the call: the report reader reaches `@/lib/db`.
  const { releaseNotice } = await import("@/lib/scan/deep/notice");
  const notice = await releaseNotice({ siteId: account.siteId, domain: account.domain });
  // The first check completed, so a later one that fell short is never told as the first.
  return notice !== null && OF_THE_FIRST.includes(notice.key) && (await readPass()).steps !== undefined ? null : notice;
});

/** One read of the pass a request: reading it latches the release deadline. */
const readPass = cache(async function readPass(): Promise<DeepPassProgress> {
  const account = await requireSetUpAccount();
  // Imported at the call: it reaches `@/lib/db` (`provider.ts`'s reason).
  return (await import("@/lib/scan/deep/progress")).passProgressFor(account.siteId);
});

/** How the first page's steps ended: `next` where their free page is on their own website, so the first one here is the next. */
export type StepsEnded = "finished" | "next" | "unwritten" | "next-unwritten";

/** `null` while the steps run, and once the customer has closed them. */
export async function readStepsEnded(): Promise<StepsEnded | null> {
  const { steps } = await readPass();
  if (steps === undefined || steps === "closed") return null;
  const { siteId } = await requireSetUpAccount();
  return (await import("@/lib/free-page/live").then((m) => m.pageOnOwnSite(siteId)).catch(spare(null))) === null ? steps : steps === "finished" ? "next" : "next-unwritten";
}

export const readOnboarding = cache(async function readOnboarding(): Promise<OnboardingState> {
  const account = await requireSetUpAccount();
  // A homepage's first check starts once its name is on its site.
  if (account.homepage !== undefined && account.domain === "") return { kind: "none" };
  const progress = await readPass();
  if (progress.running) return onboardingPanel({ progress, notice: null, weekZero: true });

  const weekZero = (await readWeeks()).kind === "none";
  const state = weekZero
    ? onboardingPanel({ progress, notice: await readReleaseNotice(), weekZero })
    : ({ kind: "none" } as const);
  if (state.kind !== "none") return state;
  // A pass that just ended says how, rather than vanishing.
  const { recentPassEnd } = await import("@/lib/scan/deep/pass-end");
  const end = await recentPassEnd(account.siteId);
  return end === null ? state : { kind: "ended", end };
});
