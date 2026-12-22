// BUILD §9 — the publishing type leaf: the one module here that imports nothing from `src/lib/publish/`, so every leaf
// names its contracts from it and the subsystem is acyclic at file level (ADR-092).
// It imports `Measured<T>` (REQ-004 forbids a per-module trichotomy) and `CopyKey`, neither of which imports back.
import type { Measured } from "@/lib/measure/measured";
import type { CopyKey } from "@/lib/presentation/copy";

// ── The ten states ──────────────────────────────────────────────────────

/** §9's ten states and no eleventh; "held" is the absence of an edge, not a state (`switch/index.ts`). */
export type State =
  | "planned"
  | "generating"
  | "in_review"
  | "approved"
  | "publishing"
  | "published"
  | "skipped"
  | "failed"
  | "needs_attention"
  | "unpublished";

/** Who moved a page; a transition is never anonymous, and some edges are open to the customer only. */
export type Actor =
  | { kind: "customer"; userId: string }
  | { kind: "system"; job: "draft/generate" | "draft/links" | "draft/test" | "publish/execute" | "publish/retry" | "publish/verify" | "content/recheck" | "weekly/refresh" | "weekly/facts" };

/** One entry of `drafts.transitions`, append-only: one per move, never rewritten, rendered by no surface. */
export interface TransitionRecord {
  from: State;
  to: State;
  actor: Actor;
  reason?: string;
  at: string;
}

// ── Failure, delivery, unpublish ────────────────────────────────────────

/** Here because `DeliveryResult.reason` names it; `RETRYABLE` is policy and stays in `attempt/`. */
export type FailureReason =
  // repeated attempt could clear it — retried, at most three times (§9)
  | "network"
  | "timeout"
  | "destination_unavailable"
  | "rate_limited"
  // repeated attempt could not clear it — straight to needs_attention
  | "dns_not_pointed"
  | "destination_rejected"
  | "no_destination";

export interface DeliveryResult {
  ok: boolean;
  /** The public address, set on every successful delivery (ADR-084); optional only because a failure has none. */
  liveUrl?: string;
  reason?: FailureReason;
}

/** What a put-back's write at the destination answered. */
export type RestoreResult = { ok: true } | { ok: false; reason: FailureReason };

export type UnpublishResult = { ok: true; outcome: UnpublishOutcome } | { ok: false; reason: FailureReason };

/** `publications.unpublish_outcome`: the page is off the hosted subdomain. */
export type UnpublishOutcome = "removed";

// ── Verification (BP-049 owns the behaviour; the shapes live here) ───────

/** Here, implemented by `verify/`, since the page record names the outcome and declaring it there would close a cycle. */
export type VerifyChecks = {
  reachable: Measured<boolean>;
  indexable: Measured<boolean>;
  sitemap: Measured<boolean>;
  aiReadable: Measured<boolean>;
};

export type NotConfirmed = "unreachable" | "server_error" | "redirected_away" | "not_our_page";

/** ADR-085: `page_not_found` and `could_not_confirm` carry different payloads so they cannot share a shape: one retires a
 *  page from judgement for ever, the other leaves it judged. `checkedAt` is on all three; a check not yet run is a
 *  `VerifyDisposition`, never a fourth "pending" arm. */
export type VerifyOutcome =
  | { outcome: "found"; checks: VerifyChecks; checkedAt: Date }
  | { outcome: "page_not_found"; status: 404 | 410; checkedAt: Date }
  | { outcome: "could_not_confirm"; why: NotConfirmed; checkedAt: Date };

/** REQ-062 c6: the sitemap and the robots policy, two kinds and no third; reachability is c4's, not a site condition.
 *  Recorded only from an answer the site gave: otherwise the check is `unmeasured` for that page alone. */
export type SiteConditionKind = "publishes_no_sitemap" | "robots_blocks_site";

/** `foundAt`, as criterion 6 requires the date; a condition is only as fresh as the last check, as nothing goes back to look. */
export interface SiteCondition {
  kind: SiteConditionKind;
  foundAt: Date;
}

export type VerifyDisposition =
  | { kind: "not_yet"; dueAt: Date }
  | { kind: "due" }
  | { kind: "done"; result: VerifyOutcome }
  | { kind: "never"; because: "taken_down_first" | "no_live_address" };

// ── Destinations ────────────────────────────────────────────────────────

/** The one destination: a subdomain of the customer's domain. */
export type DestinationKind = "hosted";

/** §10's `destinations.health` enum; what is wrong is a `HealthReason`, never a fourth state (ADR-086). */
export type DestinationHealth = "ok" | "expired" | "error";

/** What the last check concluded, closed: the customer reads three states, and this selects the line under
 *  one. */
export type HealthReason =
  | "never_connected"
  | "dns_unset"
  | "dns_elsewhere"
  | "unreachable"
  | "destination_rejected";

/** Everything a surface may see about a destination. No field can hold a vendor string. `copy.line` is `null` where the state adds no line. */
export interface DestinationView {
  id: string;
  kind: DestinationKind;
  /** Rendered as working / needs reconnecting / failing. */
  health: DestinationHealth;
  reason: HealthReason | null;
  lastCheckedAt: Date;
  /** Pages waiting on this destination now: a derived count, never a sentence. */
  heldPages: number;
  /** The customer's own host the pages are served at (SPEC §5), or `null` before one is set. */
  hostname: string | null;
  /** The domain list's word: "waiting for DNS" then "live" (SPEC §5); `null` with no host. */
  hostnameState: "pending_dns" | "live" | null;
  copy: {
    state: Extract<CopyKey, `settings.destination.health.${string}`>;
    line: Extract<CopyKey, `publish.destination.line.${string}`> | null;
  };
}

/** What an adapter is handed, rendered by `render/markdown.ts`, the one renderer every surface shares. */
export interface RenderedPage {
  title: string;
  slug: string;
  bodyMd: string;
  meta: Readonly<Record<string, unknown>>;
  /** The existing page this updates (§7's third asset kind); an adapter changes that address and never mints a second. */
  updateOf?: string;
}

export interface DestinationAdapter {
  kind: DestinationKind;
  /** MUST be idempotent on `idempotencyKey` (the draft id): a repeat finds the existing page, never a second (ADR-080). */
  deliver(page: RenderedPage, idempotencyKey: string): Promise<DeliveryResult>;
  unpublish(pub: PublicationRef): Promise<UnpublishResult>;
  /** SPEC §7: the customer's put-back of a page their take-down left `removed`. */
  restore(pub: PublicationRef): Promise<RestoreResult>;
}

/** The one publication an adapter takes down or puts back. */
export interface PublicationRef {
  id: string;
  siteId: string;
}

// ── The draft, as the machine sees it ───────────────────────────────────

/** The governing pair: four members, since REQ-073 c4's change is "mode, veto window, publish time or time zone" and
 *  the last two decide when a page goes out (REQ-057 c8). No fifth: destination health is not one (BP-046 decision 5). */
export interface GoverningPair {
  mode: "autopilot";
  vetoHours: number;
  /** `HH:mm`, 24-hour, read in `timezone`. */
  publishTime: string;
  /** IANA name, or `null` where none is stated (REQ-073 c1): such a page is held, never published in a zone nobody chose. */
  timezone: string | null;
}

/** The stop link a telling carries, here since `veto.ts` imports `transition()` and would close a cycle. `expiresAt` is
 *  `null` at a zero window, where none is issued (REQ-057 c7). */
export interface VetoLink {
  token: string;
  expiresAt: Date | null;
}

/** `drafts.told`: what was last said; without a `pair` it is only why no mail has left (`unsent`). `pair` is compared; `kind` and `publishesAt` are what was said; the destination
 *  clause is not compared (BP-046 decision 5). */
export interface ToldRecord {
  pair: GoverningPair;
  /** `approval_only` is only read, from older rows; nothing writes it. */
  kind: "interval" | "no_interval" | "approval_only";
  publishesAt: string | null;
  sentAt: string;
  /** Whether a mail left with it; `false` with the mail off, absent on older rows. */
  mailed?: boolean;
}

/** What the publishable rule and the guards are handed; this leaf declares the shape and populates nothing. */
export interface DraftView {
  id: string;
  siteId: string;
  state: State;
  vetoDeadline: Date | null;
  approvedAt: Date | null;
  approvedBy: Actor | null;
  hasUnsavedEdit: boolean;
  claimRecheckOutstanding: boolean;
  /** What the customer was last told, or `null`: the record, not a verdict, which `toldCurrentPair` decides against
   *  `governing`, never a second copy of the rule (REQ-057 c8). */
  told: ToldRecord | null;
  /** The site-local date the page publishes on; a window never moves it. */
  scheduledFor?: string | null;
  governing: GoverningPair;
}
