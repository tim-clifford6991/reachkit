// BUILD §9 — the named guards, one function each, each delegating every fact it does not own (the switch, the
// ceilings, the veto leaf's rule), since a second copy of a rule drifts.
// Evaluated lazily in `GUARDS` order, the first failure naming itself, so a move the switch refuses never counts a week first.
import type { Actor, DraftView, State, TransitionRecord } from "../types";
import { isPublishingOn, reachKitStopped } from "../switch";
import { ceilingRoom } from "../ceilings";
import { destinationWorking } from "../destinations";
import { PUBLISHABLE_RULE } from "../publishable/rule";
import { canPutBack, takenDownByCustomer, type Hold } from "../take-down/standing";
import { RESTORE_EARNING, type GuardId } from "./table";

/** The draft as the machine reads it: the view the rules take, plus the row facts only the machine consults. */
export interface MachineDraft extends DraftView {
  /** §8's hard rules as the pipeline recorded them; never ran is not passed. */
  hardRulesPassed: boolean;
  /** `drafts.transitions`, append-only, read here only for whether the page ever entered review. */
  transitions: readonly TransitionRecord[];
  /** An undated version correcting a changed fact on a live page, or rewritten around one (SPEC §7): no day's page, so no day ceiling holds it. */
  outside?: "correction" | "rewrite";
  /** The customer's hold this system move crosses, resolved once by `transition()` where `page_not_customers` runs. */
  hold?: Hold | null;
}

/** The seam for the veto leaf's predicate: approved and due. */
export interface PublishableRule {
  becomesPublishable(draft: DraftView, at: Date): boolean;
}

/** Everything a guard may reach for, injected so each stays pure and a test needs no database. */
export interface GuardDeps {
  /** BUILD §8 hard rule 4: no route puts a page carrying a forbidden claim on the customer's site; this is its one gate. */
  claimRecheckOutstanding(draftId: string): Promise<boolean>;
  /** The entry a failed check matched, the customer's own words, so no claim is attributed to one who never made it. */
  outstandingMatch(draftId: string): Promise<{ matchedEntry: string } | null>;
  /** REQ-092 c1's stop. Takes the site for a per-account stop; §11's halt is deployment-wide, so the default reads none. */
  reachKitStopped(siteId: string): Promise<boolean>;
  isPublishingOn(siteId: string): Promise<boolean>;
  hasCeilingRoom(siteId: string, at: Date): Promise<boolean>;
  destinationWorking(siteId: string): Promise<boolean>;
  /** SPEC §3: the billing gate's one answer; a suite that names none is a paid site. */
  hasActiveAccess?(siteId: string): Promise<boolean>;
  /** The customer's hold a system move of this draft crosses; a suite that names none holds nothing. */
  customersHold?(draftId: string, to: State): Promise<Hold | null>;
  rule: PublishableRule;
}

export const DEFAULT_GUARD_DEPS: GuardDeps = Object.freeze({
  // At the call: `@/lib/generate` reaches `@/lib/db`, and surfaces that only render a draft's state import this module.
  async claimRecheckOutstanding(draftId: string): Promise<boolean> {
    const { claimRecheckOutstanding } = await import("@/lib/generate");
    return claimRecheckOutstanding(draftId);
  },
  async outstandingMatch(draftId: string): Promise<{ matchedEntry: string } | null> {
    const { outstandingMatch } = await import("@/lib/generate");
    return outstandingMatch(draftId);
  },
  reachKitStopped,
  isPublishingOn,
  async hasCeilingRoom(siteId: string, at: Date): Promise<boolean> {
    return (await ceilingRoom(siteId, at)).room;
  },
  destinationWorking,
  // At the call, as above: the billing gate reaches `@/lib/db`.
  async hasActiveAccess(siteId: string): Promise<boolean> {
    const { hasActiveAccess } = await import("@/lib/account/billing");
    return hasActiveAccess(siteId);
  },
  async customersHold(draftId: string, to: State): Promise<Hold | null> {
    return (await import("../take-down/standing")).holdFor(draftId, to);
  },
  // By file, not the `publishable/` barrel, which re-exports `veto.ts` and would close a cycle (ADR-092).
  rule: PUBLISHABLE_RULE,
});

export interface GuardContext {
  draft: MachineDraft;
  by: Actor;
  at: Date;
  deps: GuardDeps;
  /** The address's facts a restore is judged on, read by its caller from Search Console and the address's rows. */
  earning?: EarningAddress;
  reason?: string;
}

/** Which of the customer's holds refuses which system move, the one place this matrix lives (SPEC §6, §7): every new
 *  version, a fact correction too, and every 301; a rollback where it is ReachKit's; a withdraw for harm unless edited. */
const REFUSED_BY: Readonly<Record<string, readonly Hold[]>> = { update: ["edited", "taken_down", "stopped"], moved: ["edited", "taken_down", "stopped"], rollback: ["edited", "taken_down"], withdraw: ["edited"] };

/** `impressions` is `null` where the address is not measured, which never counts as 0. */
export interface EarningAddress {
  impressions: number | null;
  restoredBefore: boolean;
}

/** One function per `GuardId`, named for the id. Total over the union, so
 *  no guard can be named on an edge without one. */
export const GUARD_FNS: Readonly<Record<GuardId, (c: GuardContext) => Promise<boolean>>> =
  Object.freeze({
    async draft_passed_hard_rules(c: GuardContext): Promise<boolean> {
      return c.draft.hardRulesPassed;
    },

    async never_entered_review(c: GuardContext): Promise<boolean> {
      return !c.draft.transitions.some((record) => record.to === "in_review");
    },

    async customer_initiated(c: GuardContext): Promise<boolean> {
      return c.by.kind === "customer";
    },

    async put_back_window(c: GuardContext): Promise<boolean> {
      return canPutBack(c.draft.transitions, c.at);
    },

    async unpublished_by_move(c: GuardContext): Promise<boolean> {
      const last = c.draft.transitions[c.draft.transitions.length - 1];
      return last?.to === "unpublished" && last.reason === "moved" && !takenDownByCustomer(c.draft.transitions);
    },

    async address_earning(c: GuardContext): Promise<boolean> {
      return (c.earning?.impressions ?? 0) > 0;
    },

    async address_not_restored(c: GuardContext): Promise<boolean> {
      return c.earning?.restoredBefore === false && !c.draft.transitions.some((record) => record.reason === RESTORE_EARNING);
    },

    async publishable_and_due(c: GuardContext): Promise<boolean> {
      return c.deps.rule.becomesPublishable(c.draft, c.at);
    },

    /** A refusal takes no edge, so a held page keeps its state and `publishable_since` and resumes in order. */
    async reachkit_not_stopped(c: GuardContext): Promise<boolean> {
      return !(await c.deps.reachKitStopped(c.draft.siteId));
    },

    /** Read off the draft `transition()` resolved once, so this guard and the publishable rule cannot disagree. */
    async no_outstanding_claim_recheck(c: GuardContext): Promise<boolean> {
      return !c.draft.claimRecheckOutstanding;
    },

    async site_paid(c: GuardContext): Promise<boolean> {
      return c.deps.hasActiveAccess === undefined || (await c.deps.hasActiveAccess(c.draft.siteId));
    },

    async publishing_switch_on(c: GuardContext): Promise<boolean> {
      return c.deps.isPublishingOn(c.draft.siteId);
    },

    async within_ceilings(c: GuardContext): Promise<boolean> {
      return c.draft.outside !== undefined || c.deps.hasCeilingRoom(c.draft.siteId, c.at);
    },

    async destination_working(c: GuardContext): Promise<boolean> {
      return c.deps.destinationWorking(c.draft.siteId);
    },

    async page_not_customers(c: GuardContext): Promise<boolean> {
      const move = c.draft.state !== "published" ? "update" : c.reason === "moved" ? "moved" : c.reason === RESTORE_EARNING ? "rollback" : "withdraw";
      return c.draft.hold == null || !REFUSED_BY[move]!.includes(c.draft.hold);
    },
  });
