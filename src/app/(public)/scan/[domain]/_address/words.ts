// SPEC §2 — the report's client controls' sentences, written on the server.
//
// Only Server Components import this file: a `copy()` call in a client
// module ships the whole registry to the browser for a handful of strings.
// Each control is handed its words already written, the way `ScanForm`
// takes `scanFormWords()`; a sentence holding what only the browser knows
// keeps its slots, and the control fills them with `fill()`.
import { BATTERY } from "@/lib/config/constants";
import { copy, sentence, type CopyKey } from "@/lib/presentation/copy";
import { BUSINESS_KIND_NAMES, type BusinessKind } from "@/lib/market/kinds";
import type { StageName } from "@/lib/scan/stages";
import type { StageState } from "./progress";
import type { FillingCardName } from "./scanning";
import type { RetryRefusal } from "@/lib/scan/retry";
import type { CorrectionRefusal } from "@/app/api/report/[domain]/correct/route";
import { pressRefusalWords, REFUSAL_KEY, waitWords, type PressRefusal } from "./refusal";
import type { AddressRefusal } from "./state";

/** The searches a free scan checks, from the battery's own count. */
const SEARCHES = { searches: String(BATTERY.QUESTIONS) };

/** One word per `StageName`; a stage with no key cannot render. */
const STAGE_KEY = {
  reading_your_site: "stage.reading_your_site",
  reading_access_rules: "stage.reading_access_rules",
  reading_your_market: "stage.reading_your_market",
  checking_your_presence: "stage.checking_your_presence",
  asking_the_twelve: "stage.asking_the_twelve",
  scoring: "stage.scoring",
} as const satisfies Record<StageName, CopyKey>;

/** Each stage's sub-line: what it finds out, in the board's words. */
const STAGE_LINE = {
  reading_your_site: "stage.reading_your_site.line",
  reading_access_rules: "stage.reading_access_rules.line",
  reading_your_market: "stage.reading_your_market.line",
  checking_your_presence: "stage.checking_your_presence.line",
  asking_the_twelve: "stage.asking_the_twelve.line",
  scoring: "stage.scoring.line",
} as const satisfies Record<StageName, CopyKey>;

export type ProgressWords = ReturnType<typeof progressWords>;
export function progressWords() {
  const stage = {} as Record<StageName, { title: string; line: string }>;
  for (const name of Object.keys(STAGE_KEY) as StageName[]) {
    stage[name] = { title: copy(STAGE_KEY[name], SEARCHES), line: copy(STAGE_LINE[name]) };
  }
  return {
    stage,
    status: { done: copy("stage.status.done"), active: copy("stage.status.working"), pending: copy("stage.status.next") } satisfies Record<StageState, string>,
    stalled: copy("scan.waiting.stalled"),
    elapsed: sentence("stage.elapsed"),
    started: sentence("stage.started"),
  };
}

export type RescanWords = ReturnType<typeof rescanWords>;
export function rescanWords() {
  const refused = {} as Record<PressRefusal["reason"], string>;
  for (const reason of Object.keys(REFUSAL_KEY) as AddressRefusal["reason"][]) refused[reason] = sentence(REFUSAL_KEY[reason]);
  // "We can't show this report" would be false beside the report that is shown.
  refused.unavailable = sentence("retry-part.refused.unavailable");
  refused.cooldown = sentence("notice.refused.cooldown");
  return { running: copy("scan.rescanning.line"), failed: copy("notice.measurement-failed"), progress: progressWords(), refused, wait: waitWords() };
}

/** The three that mean "this part is not missing" share one line because
 *  they are one fact to the reader: it is already measured. */
const RETRY_REFUSAL = {
  no_budget_left: "retry-part.refused.no-budget",
  not_cut_off: "retry-part.refused.already-measured",
  part_present: "retry-part.refused.already-measured",
  no_current_report: "retry-part.refused.unavailable",
  domain_removed: "retry-part.refused.unavailable",
  scanning_unavailable: "retry-part.refused.unavailable",
  scan_running: "retry-part.refused.unavailable",
} as const satisfies Record<RetryRefusal, CopyKey>;

export type RetryPartWords = ReturnType<typeof retryPartWords>;
export function retryPartWords() {
  return {
    label: copy("control.retry-part"),
    running: copy("retry-part.running"),
    failed: copy("notice.measurement-failed"),
    refused: written(RETRY_REFUSAL),
    press: pressRefusalWords(),
    progress: progressWords(),
  };
}

const CORRECTION_REFUSAL = {
  in_progress: "correction.refused.running",
  already_running: "correction.refused.running",
  scan_running: "correction.refused.scan-running",
  used: "correction.refused.used",
  exhausted: "correction.refused.used",
  already_used: "correction.refused.used",
  report_too_old: "correction.refused.too-old",
  domain_removed: "correction.refused.unavailable",
  no_current_report: "correction.refused.unavailable",
  scanning_unavailable: "correction.refused.unavailable",
} as const satisfies Record<CorrectionRefusal, CopyKey>;

export type CorrectionWords = ReturnType<typeof correctionWords>;
/** `unread`: the report read no market, so the control asks for one and promises no AI answers to reuse. */
export function correctionWords(unread = false) {
  return {
    open: copy(unread ? "correction.open.unread" : "verdict.not-your-market"),
    running: copy("correction.running"),
    failed: copy("correction.failed"),
    ended: copy("notice.correction-failed"),
    label: copy("correction.field.label"),
    submit: copy("correction.submit"),
    line: copy(unread ? "correction.line.unread" : "correction.line"),
    cancel: copy("correction.cancel"),
    refused: written(CORRECTION_REFUSAL),
    press: pressRefusalWords(),
    progress: progressWords(),
  };
}

export type ReadAsWords = ReturnType<typeof readAsWords>;
export function readAsWords() {
  const kind = {} as Record<BusinessKind, string>;
  for (const name of BUSINESS_KIND_NAMES) kind[name] = copy(`report.read.as.kind.${name}`);
  return {
    kind,
    what: sentence("report.read.as.what"),
    local: sentence("report.read.where.local"),
    national: sentence("report.read.where.national"),
    international: copy("report.read.where.international"),
  };
}

const CARD_TITLE = {
  read: "report.read.title",
  readers: "scan.filling.readers",
  competitors: "scan.filling.competitors",
  score: "scan.get.score",
  searches: "scan.filling.searches",
  ai: "scan.filling.ai",
} as const satisfies Record<FillingCardName, CopyKey>;

/** Where the domain sits in the head's sentence; never a character a domain holds. */
const DOMAIN_SLOT = "\u0000";

export type ScanningWords = ReturnType<typeof scanningWords>;
export function scanningWords() {
  const [before = "", after = ""] = copy("scan.head", { domain: DOMAIN_SLOT }).split(DOMAIN_SLOT);
  const card = {} as Record<FillingCardName, string>;
  for (const name of Object.keys(CARD_TITLE) as FillingCardName[]) card[name] = copy(CARD_TITLE[name], SEARCHES);
  return {
    head: [before, after] as const,
    eyebrow: copy("scan.eyebrow"),
    waiting: copy("scan.waiting.line"),
    failed: copy("scan.waiting.failed"),
    unstarted: copy("scan.waiting.unstarted"),
    openReport: copy("first-page.report"),
    copyLink: copy("copy-link.label"),
    progressTitle: copy("scan.progress.title"),
    started: sentence("stage.started"),
    fillingTitle: copy("scan.filling.title"),
    fillingGrey: copy("scan.filling.grey"),
    card,
    badge: { done: copy("scan.filling.found"), active: copy("stage.status.working"), pending: copy("stage.status.next") } satisfies Record<StageState, string>,
    pages: sentence("scan.filling.pages"),
    buyer: sentence("scan.filling.buyer"),
    reader: {
      google: copy("scan.filling.reader.google"),
      ai: copy("scan.filling.reader.ai"),
      in: copy("scan.filling.reader.in"),
      out: copy("scan.filling.reader.out"),
      fix: copy("scan.filling.reader.fix"),
    },
    search: { in: copy("scan.filling.search.in"), out: copy("scan.filling.search.out") },
    readAs: readAsWords(),
    progress: progressWords(),
  };
}

/** The lead route answers with one of these keys; an unexpected one reads as unavailable. */
export type LeadWords = ReturnType<typeof leadWords>;
export function leadWords() {
  const answer: Partial<Record<CopyKey, string>> = written({ "lead.accepted": "lead.accepted", "lead.invalid_address": "lead.invalid_address", "lead.limited": "lead.limited", "lead.unavailable": "lead.unavailable" });
  return {
    label: copy("free-page.email.label"),
    placeholder: copy("free-page.email.placeholder"),
    submit: copy("free-page.submit"),
    answer,
    unavailable: copy("lead.unavailable"),
  };
}

/** Each handle's line, written. */
function written<H extends string>(keys: Readonly<Record<H, CopyKey>>): Record<H, string> {
  const out = {} as Record<H, string>;
  for (const handle of Object.keys(keys) as H[]) out[handle] = copy(keys[handle]);
  return out;
}
