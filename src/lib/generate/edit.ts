// SPEC §7 (#789) — the founder's edit, saved and re-checked.
//
// The draft editor saves the title, the body and the meta description the
// founder typed. The words land first and are never refused for what they
// say: a save that failed a rule and dropped the text would lose the one
// thing the editor promises to keep. What an edit changes is whether the
// page may publish, and that is decided the way generation decides it —
// the same battery (`./rules`) and the same claim check over the edited
// text, recorded in the same columns (`claim_check`, `rule_failures`,
// `hard_rules_passed`).
//
// **Held from the instant the text changes.** The write that stores the new
// text clears the last verdict and `hard_rules_passed` in the same patch,
// so no moment exists where the stored text carries a verdict reached on
// other words. A re-check that could not run — no scan, a model that did
// not answer, the ceiling — leaves the page held, and the save still
// succeeded. The publishing engine's guards (`no_outstanding_claim_recheck`,
// `draft_passed_hard_rules`) read those columns on every route into an
// attempt.
//
// **The veto window is not this module's.** An edit moves no state and
// writes no `veto_deadline`. A page the rules stopped (`needs_attention`,
// never in review) is editable too (#1180); the outcome carries the state it
// was saved in, and the caller takes a passing save into review.
//
// The battery's input is the written page's own (`./pipeline/battery.ts`),
// over the stored pack; `ownWords` is the one way an edit differs.
import { DRAFT_EDIT_MAX_CHARS } from "@/lib/config/constants";
import { isEditableDraft } from "@/lib/publish/machine/table";
import { readFaq } from "@/lib/publish/render/faq";
import type { State } from "@/lib/publish/types";
import { withDraftCost } from "./cost";
import { claimCheck, type ClaimVerdict } from "./claims/check";
import { claimNow } from "./claims/outstanding";
import type { WrittenType } from "@/lib/opportunities/content-type";
import { batteryInputs } from "./pipeline/battery";
import type { LaidSection } from "./pipeline/compose";
import { buildPack, readPack, type ContextPack, type PackClaim, type PackInputs } from "./pipeline/pack";
import { NO_RESEARCH } from "./pipeline/research";
import { siteSets, storedBasis } from "./recheck";
import {
  readRecordedRules,
  readRecordedRun,
  recordedRulesValue,
  recordedRunValue,
  type RecordedRun,
  recordedVerdictValue,
  stops,
} from "./record";
import { runHardRules } from "./rules";
import { pageText } from "./rules/text";
import type { RuleFailure } from "./rules/types";
import { generateStore, type DraftRow } from "./store";
import { TEMPLATES } from "./templates";

export interface DraftEdit {
  siteId: string;
  draftId: string;
  title: string;
  bodyMd: string;
  /** The meta description (`drafts.meta.description`). */
  description: string;
  at?: Date;
}

export type DraftEditOutcome =
  | {
      ok: true;
      savedAt: Date;
      /** The verdict recorded for the saved text; `null` where no check ran. */
      claim: ClaimVerdict | null;
      /** The battery's failures on the saved text; `null` where it did not run. */
      failed: readonly RuleFailure[] | null;
      /** What that battery asked of the text (`meta.checks`); `null` where
       *  it did not run or the row records none. */
      run: RecordedRun | null;
      /** Whether the saved text may publish — every rule and the claim check passed. */
      passed: boolean;
      /** Whether that answer differs from the one the page had before the save. */
      moved: boolean;
      /** The page's state when the text was saved. */
      state: State;
    }
  | { ok: false; refused: "not_editable" | "too_large" };

type Meta = Record<string, unknown>;

/** The title a save stores: an emptied one keeps the stored one, so no page goes live without a title. */
export const keptTitle = (typed: string, stored: string | null): string => (typed.trim() === "" ? (stored ?? "") : typed);

function metaOf(row: DraftRow): Meta {
  return typeof row.meta === "object" && row.meta !== null ? { ...(row.meta as Meta) } : {};
}

function stringAt(meta: Meta, key: string): string | null {
  const value = meta[key];
  return typeof value === "string" ? value : null;
}

/** What the page was written from: its pack, with any source its row keeps beside it (a page placed by hand), or one
 *  built from the row where it has none. */
function packOf(meta: Meta, inputs: Omit<PackInputs, "type" | "category" | "byline" | "voice" | "profile" | "research" | "sitePages" | "links">): ContextPack {
  const type = String(meta.contentType);
  const pack = readPack(meta) ?? buildPack({ ...inputs, type: Object.hasOwn(TEMPLATES, type) ? (type as WrittenType) : "documentation", category: "", byline: null, voice: null, profile: null, research: NO_RESEARCH, sitePages: [], links: [] });
  const kept = (Array.isArray(meta.marketFacts) ? (meta.marketFacts as (Partial<PackClaim> | null)[]) : []).flatMap((fact) =>
    typeof fact?.url === "string" && typeof fact.passage === "string" && !pack.claims.some((claim) => claim.url === fact.url && claim.passage === fact.passage)
      ? [{ kind: "guide", title: "", readAt: pack.builtAt, ...fact, product: fact.product ?? undefined, about: fact.about ?? undefined } as PackClaim]
      : []
  );
  return { ...pack, claims: [...pack.claims, ...kept] };
}

/** A `fix_page` draft (#690) records what the update carries in `meta.fix`,
 *  and delivery reads it from there. */
function fixOf(meta: Meta): Meta | null {
  const fix = meta.fix;
  return typeof fix === "object" && fix !== null ? (fix as Meta) : null;
}

function logEdit(detail: Record<string, string | number | boolean | null>): void {
  // Never the title, the body or the description.
  console.log(JSON.stringify({ event: "draft_edit_saved", ...detail }));
}

export async function saveDraftEdit(typed: DraftEdit): Promise<DraftEditOutcome> {
  const at = typed.at ?? new Date();
  const store = generateStore();
  const row = await store.draftById(typed.draftId);
  // Ownership and editability together: another site's draft reads exactly
  // like one that has left review.
  if (row === null || row.site_id !== typed.siteId || !isEditableDraft(row.state as State, enteredReview(row))) {
    return { ok: false, refused: "not_editable" };
  }
  const state = row.state as State;
  const a = { ...typed, title: keptTitle(typed.title, row.title) };
  if (a.bodyMd.length + a.title.length + a.description.length > DRAFT_EDIT_MAX_CHARS) {
    return { ok: false, refused: "too_large" };
  }

  const meta = metaOf(row);
  const fix = fixOf(meta);
  const before = { title: row.title ?? "", bodyMd: row.body_md ?? "", description: stringAt(meta, "description") ?? "" };
  const changed =
    a.title !== before.title || a.bodyMd !== before.bodyMd || a.description !== before.description;

  if (!changed && row.claim_check !== null) {
    // Nothing to write and nothing to spend: the recorded verdict already
    // speaks for this text. A text whose last re-check could not run is
    // checked again.
    const site = await store.siteFacts(a.siteId);
    return { ok: true, savedAt: at, state, moved: false, ...recorded(row, site === null ? null : claimNow(row, site.doNotClaim)) };
  }

  const nextMeta: Meta = {
    ...meta,
    description: a.description,
    // The page as ReachKit wrote it, kept once so the authorship label and
    // the heading rule read the generated text rather than the latest edit.
    body_md_generated: stringAt(meta, "body_md_generated") ?? before.bodyMd,
    first_edited_at: stringAt(meta, "first_edited_at") ?? at.toISOString(),
    last_saved_at: at.toISOString(),
  };
  // D51: the H1 was written beside the title it had. A founder's own title
  // is the page's heading too.
  if (a.title !== before.title) delete nextMeta.heading;
  // The last run's record spoke for other words (issue 1394).
  delete nextMeta.checks;
  if (fix !== null) {
    nextMeta.fix = {
      ...fix,
      ...(fix.title === null || fix.title === undefined ? {} : { title: a.title }),
      ...(fix.description === null || fix.description === undefined ? {} : { description: a.description }),
    };
  }

  await store.patchDraft(a.draftId, {
    title: a.title,
    body_md: a.bodyMd,
    meta: nextMeta,
    claim_check: null,
    rule_failures: null,
    hard_rules_passed: false,
  });

  const checked = await recheck(row, a, nextMeta, fix !== null).catch((error: unknown) => {
    logEdit({ siteId: a.siteId, draftId: a.draftId, recheck: "threw", detail: String(error) });
    return null;
  });
  const held = { ok: true, savedAt: at, state, claim: null, failed: null, run: null, passed: false, moved: row.hard_rules_passed === true } as const;
  if (checked === null) return held;

  const passed = !checked.failed.some((failure) => stops(failure)) && checked.claim.state === "passed";
  // Another tab may have saved other words while this check ran, and a verdict speaks only for the text it read.
  const landed = await store.patchDraft(a.draftId, {
    claim_check: recordedVerdictValue(checked.claim),
    rule_failures: checked.failed,
    ...(checked.run === null ? {} : { meta: { ...nextMeta, checks: checked.run } }),
    hard_rules_passed: passed,
  }, at.toISOString());
  if (landed === false) return held;
  logEdit({
    siteId: a.siteId,
    draftId: a.draftId,
    claim: checked.claim.state,
    failed: checked.failed.map((failure) => failure.rule).join(","),
    passed,
  });
  return { ok: true, savedAt: at, state, claim: checked.claim, failed: checked.failed, run: checked.run, passed, moved: passed !== (row.hard_rules_passed === true) };
}

/** Whether the page ever entered review — the fact §9's
 *  `never_entered_review` guard reads, off the same record. */
function enteredReview(row: DraftRow): boolean {
  return Array.isArray(row.transitions) && row.transitions.some((move: { to?: unknown } | null) => move?.to === "in_review");
}

/** An unchanged save answers with what the row already records, its claims against the list as it stands. */
function recorded(row: DraftRow, claim: ClaimVerdict | null): { claim: ClaimVerdict | null; failed: readonly RuleFailure[] | null; run: RecordedRun | null; passed: boolean } {
  const failed = readRecordedRules(row.rule_failures);
  const passed = claim !== null && claim.state === "passed" && failed !== null && !failed.some((failure) => stops(failure));
  return { claim, failed, run: readRecordedRun(row.meta), passed };
}

async function recheck(
  row: DraftRow,
  a: DraftEdit,
  meta: Meta,
  isFix: boolean
): Promise<{ claim: ClaimVerdict; failed: RuleFailure[]; run: RecordedRun | null } | null> {
  const store = generateStore();
  const site = await store.siteFacts(a.siteId);
  const report = await store.latestReport(a.siteId);
  // No list to check against, or no scan to ledger the check to: the page
  // stays held until a save can run it.
  if (site === null || report === null) return null;

  const words = { title: a.title, heading: stringAt(meta, "heading") ?? a.title, description: a.description, markdown: a.bodyMd, faq: readFaq(meta) };
  return withDraftCost({ scanId: report.scanId, draftId: a.draftId }, async (cost) => {
    if (isFix) {
      // A metadata-only fix has no body; the claim check over what it
      // changes is the one rule it has.
      const claim = claimCheck({
        text: pageText(words),
        list: site.doNotClaim,
      });
      const failed: RuleFailure[] =
        claim.state === "failed" ? [{ rule: "do_not_claim", detail: { rule: "do_not_claim", matchedEntry: claim.matchedEntry } }] : [];
      return { claim, failed, run: null };
    }

    const { opportunityById } = await import("@/lib/opportunities");
    const opportunity = await opportunityById(row.opportunity_id);
    // Without its topic there is nothing to judge the page by, so it stays held.
    if (opportunity === null) return null;
    const sets = await siteSets(a.siteId, site, report);
    const pack = packOf(meta, { opportunity, site: sets.site, facts: sets.facts, report, now: new Date() });
    const basis = await storedBasis(row, pack, { ...sets, opportunity }, true);
    const page = { ...words, sections: Array.isArray(meta.sections) ? (meta.sections as LaidSection[]) : [] };
    const outcome = await runHardRules(cost, batteryInputs(basis, page, a.bodyMd, row.hard_rule_attempts >= 2));
    return { claim: outcome.claim, failed: recordedRulesValue(outcome), run: recordedRunValue(outcome, [], sets.site.young) };
  });
}
