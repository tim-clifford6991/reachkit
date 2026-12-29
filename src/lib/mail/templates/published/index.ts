// BUILD §12 — the `published` mail: "live URL + 24h checks", as a block list only. One message
// whichever outcome the check recorded: a failure, a missing page or an unconfirmed check is never
// silence. The recorded outcome replaces the four checks: no check rows under `page_not_found` or
// `could_not_confirm`, which would read "none failed". A condition of the site is its own block
// with its own date, never a fifth check row.
import type { CopyKey } from "@/lib/presentation/copy";
import type { PublishedTelling } from "@/lib/publish/verify/telling";
import { CHECK_IDS, type CheckId } from "@/lib/publish/verify/checks";
import type { SiteConditionKind, VerifyChecks, VerifyOutcome } from "@/lib/publish/types";
import { measured } from "@/lib/measure/measured";
import type { ListRow, MailBlock } from "../../blocks/types";

/** One subject per outcome, so a page nobody found is never announced as live. */
const SUBJECT: Readonly<Record<VerifyOutcome["outcome"], CopyKey>> = Object.freeze({
  found: "mail.published.subject",
  page_not_found: "mail.published.subject.not_found",
  could_not_confirm: "mail.published.subject.not_confirmed",
});
/** One headline per outcome, for the same reason. */
const HEADING: Readonly<Record<VerifyOutcome["outcome"], CopyKey>> = Object.freeze({
  found: "mail.published.heading",
  page_not_found: "mail.published.not_found.heading",
  could_not_confirm: "mail.published.not_confirmed.heading",
});
const LIVE = "calendar.stage.live" satisfies CopyKey;
const PREHEADER = "mail.published.preheader" satisfies CopyKey;
const ADDRESS = "mail.published.address_label" satisfies CopyKey;
const ACTION = "mail.published.action" satisfies CopyKey;
const REASON = "mail.reason.published" satisfies CopyKey;
const CHECKS_LABEL = "mail.published.checks_label" satisfies CopyKey;
const CHECKS_EMPTY = "mail.published.checks_empty" satisfies CopyKey;
const COUNTING = "mail.published.counting" satisfies CopyKey;

/** One subject per check: a `Record` over `CheckId`, so a fifth check needs its own name. */
const CHECK_NAME: Readonly<Record<CheckId, CopyKey>> = Object.freeze({
  reachable: "mail.published.check.reachable",
  indexable: "mail.published.check.indexable",
  sitemap: "mail.published.check.sitemap",
  aiReadable: "mail.published.check.ai_readable",
});

const PASSED = "mail.published.check_passed" satisfies CopyKey;
const FAILED = "mail.published.check_failed" satisfies CopyKey;
const OURS = "mail.published.check.ours" satisfies CopyKey;

const SITE_CONDITION_LINE: Readonly<Record<SiteConditionKind, CopyKey>> = Object.freeze({
  publishes_no_sitemap: "mail.published.site_condition.publishes_no_sitemap",
  robots_blocks_site: "mail.published.site_condition.robots_blocks_site",
});

/** The shell's US-English `SHELL_LOCALE`, restated since `src/lib` never imports `src/app`. */
const MAIL_LOCALE = "en-US";

/** When the check ran, in the customer's zone, with the zone named so nobody has to guess. */
export function formatCheckedAt(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat(MAIL_LOCALE, {
    timeZone,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(at);
}

/** A check that could not run has no row: there is nothing in it to tell the customer. */
function checkRows(checks: VerifyChecks): ListRow[] {
  return CHECK_IDS.flatMap((id) => {
    const check = checks[id];
    return check.kind === "unmeasured" ? [] : [{ label: CHECK_NAME[id], pill: { text: check.value ? PASSED : FAILED } }];
  });
}

/** The page's title and first lines, read by the sender; absent where its draft could not be read. */
export interface PublishedPage {
  readonly title: string;
  readonly markdown: string;
}

export interface PublishedMail {
  /** UI-SPEC S20's footer line: why this mail arrived. */
  readonly reason?: CopyKey;
  readonly subject: CopyKey;
  readonly preheader: CopyKey;
  readonly blocks: readonly MailBlock[];
}

/** The `published` mail for one telling, dated in the site's own zone; the checks that ran are rows under `found` only. */
export function buildPublished(a: {
  telling: PublishedTelling;
  timeZone: string;
  /** The page is on a connected hosted address, where its visits are counted. */
  counting?: boolean;
  page?: PublishedPage;
}): PublishedMail {
  const { telling } = a;
  const checkedAt = formatCheckedAt(telling.result.checkedAt, a.timeZone);
  const found = telling.result.outcome === "found";
  const opens = telling.opens ?? telling.liveUrl;
  // A "No" on an address we run is ours to fix, so no notice beside it asks the customer to.
  const ours = a.counting === true && telling.failed.length > 0;

  const blocks: MailBlock[] = [
    { block: "heading", text: HEADING[telling.result.outcome] },
    { block: "paragraph", text: telling.copy, vars: { checkedAt } },
    // The page in its frame at its stored address, "Live" only where the check found it; without the page, the address as a row.
    a.page === undefined
      ? { block: "facts", items: [{ label: ADDRESS, value: telling.liveUrl }] }
      : { block: "pageBody", pageTitle: a.page.title, written: true, markdown: a.page.markdown, address: telling.liveUrl, pageHref: opens, ...(found ? { badge: LIVE } : {}) },
  ];

  if (telling.result.outcome === "found") {
    blocks.push({
      block: "list",
      label: CHECKS_LABEL,
      // Always measured: the rows exist because the check ran.
      items: measured(checkRows(telling.result.checks), telling.result.checkedAt),
      emptyLine: CHECKS_EMPTY,
    });
    if (ours) blocks.push({ block: "paragraph", text: OURS });
    if (a.counting === true) blocks.push({ block: "paragraph", text: COUNTING });
  }

  if (telling.siteCondition !== null && !ours) {
    blocks.push({
      block: "notice",
      text: SITE_CONDITION_LINE[telling.siteCondition.kind],
      vars: { foundAt: formatCheckedAt(telling.siteCondition.foundAt, a.timeZone) },
    });
  }
  // The one button, after the evidence.
  blocks.push({ block: "action", label: ACTION, href: opens });

  return { subject: SUBJECT[telling.result.outcome], preheader: PREHEADER, reason: REASON, blocks };
}
