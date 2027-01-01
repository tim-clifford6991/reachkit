// What waits on the customer: the one page Overview's head asks about, and the technical issues Site Fixes lists.
import { describe, expect, it } from "vitest";
import { needsYouFirst, waitingIssues, type WaitingDraft } from "@/app/(account)/app/_overview/alerts";
import type { SiteIssue, SiteIssuesSection } from "@/lib/site-issues/types";

const AT = new Date(Date.UTC(2026, 8, 3, 12, 0));
const DAY = 86_400_000;

const item = (over: Partial<WaitingDraft> = {}): WaitingDraft => ({ title: "a draft", since: new Date(Date.UTC(2026, 8, 3)), href: "/app/draft/1", cause: { kind: "live_edit" }, ...over });

describe("the page Overview's head asks about", () => {
  it("is the one waiting longest, whatever order the read returned, and the read's own list is left as it was", () => {
    const pages = [item({ title: "new", since: new Date(Date.UTC(2026, 8, 2)) }), item({ title: "old", since: new Date(Date.UTC(2026, 8, 1)) })];
    expect([needsYouFirst(pages, AT)?.title, needsYouFirst([...pages].reverse(), AT)?.title]).toEqual(["old", "old"]);
    expect(pages.map((page) => page.title)).toEqual(["new", "old"]);
  });

  it("is never a page the system rescues or sets aside itself", () => {
    const stopped: NonNullable<WaitingDraft["cause"]>[] = [{ kind: "rules", rules: ["brand_gap"] }, { kind: "step", step: "claim_check" }, { kind: "adds" }, { kind: "elsewhere" }, { kind: "pack", missing: [] }];
    expect(needsYouFirst(stopped.map((cause) => item({ cause })), AT)).toBeNull();
  });

  it("a publish tried to exhaustion is re-attempted for seven days, and only then asked about", () => {
    const since = (days: number) => new Date(AT.getTime() - days * DAY).toISOString();
    expect(needsYouFirst([item({ cause: { kind: "delivery", since: since(7) } })], AT)).toBeNull();
    expect(needsYouFirst([item({ cause: { kind: "delivery", since: since(8) } })], AT)).not.toBeNull();
  });

  it("opens the settings where it waits on the destination, and the page itself otherwise, a record with no cause included", () => {
    for (const cause of [{ kind: "destination" }, { kind: "delivery" }] as const) {
      expect(needsYouFirst([item({ cause })], AT), cause.kind).toMatchObject({ actionKey: "overview.alert.needs-you.action", href: "/app/settings/pages#publishing" });
    }
    for (const cause of [{ kind: "live_edit" }, { kind: "unknown" }, null] as const) {
      expect(needsYouFirst([item({ cause })], AT)).toMatchObject({ actionKey: "overview.alert.needs-you.read", href: "/app/draft/1" });
    }
  });
});

// ── SPEC §9 on the dashboard (#572) ───────────────────────────────────
const addresses = (count: number): string[] => Array.from({ length: count }, (_, i) => `https://example.com/${i}`);
const ran = (check: SiteIssue["check"], count: number, over: Partial<SiteIssue> = {}): SiteIssue =>
  ({
    check,
    ran: true,
    count,
    over: 40,
    unit: "pages",
    severity: count === 0 ? "nothing_to_fix" : "worth_fixing",
    pages: addresses(count),
    ...(check === "slow_pages" ? { ms: addresses(count).map(() => 3_500) } : {}),
    ...over,
  }) as SiteIssue;
const section = (issues: SiteIssue[]): SiteIssuesSection => ({
  pagesChecked: 40,
  checkedPages: null,
  stoppedBy: "complete",
  issues,
});
const MONDAY = { measuredAt: AT };

describe("technical issues in Needs you", () => {
  it("only the customer's own open issues wait: an older report's titles among them, not a zero, not ReachKit's, not one that could not run", () => {
    const waiting = waitingIssues(
      section([
        ran("slow_pages", 3),
        ran("broken_links", 0),
        ran("page_titles", 5, { doer: "reachkit_rewrites" } as never),
        ran("structured_data", 5, { doer: "free_fix" } as never),
        { check: "sitemap", ran: false, because: "sitemap_unreadable" },
      ]),
      MONDAY
    );
    expect(waiting.map((w) => w.check)).toEqual(["slow_pages", "page_titles"]);
    expect(waiting[0]).toMatchObject({ count: 3, over: 40, href: "/app/issues?fix=slow_pages" });
  });

  it("a fault fixed by Monday is a zero on Monday's report, so it is gone", () => {
    const before = waitingIssues(section([ran("noindex_pages", 2), ran("phone_usability", 4)]), MONDAY);
    const after = waitingIssues(section([ran("noindex_pages", 0), ran("phone_usability", 4)]), MONDAY);
    expect(before).toHaveLength(2);
    expect(after.map((w) => w.check)).toEqual(["phone_usability"]);
    expect(waitingIssues(null, MONDAY)).toEqual([]);
  });
});

// Issue 1550: an item is something the customer can act on, from where it
// lands.
describe("a technical issue in Needs you is one the customer can act on", () => {
  it("opens the account's own view at its check, never the public report", () => {
    const [issue] = waitingIssues(section([ran("noindex_pages", 2)]), MONDAY);
    expect(issue?.href.startsWith("/app/")).toBe(true);
    expect(issue?.href).not.toContain("/scan/");
    expect(issue).toMatchObject({ fix: "check.noindex-pages.fix", pages: addresses(2) });
  });

  it("a check with nothing to name or no fix line is never an item", () => {
    const waiting = waitingIssues(
      section([
        // Counted before addresses were kept: nothing to name.
        ran("noindex_pages", 2, { pages: null }),
        ran("broken_links", 3, { unit: "links", pages: null }),
        ran("phone_usability", 4),
      ]),
      MONDAY
    );
    expect(waiting.map((w) => w.check)).toEqual(["phone_usability"]);
  });

  it("slow pages from one read are not an item; confirmed ones carry their time", () => {
    const once = waitingIssues(section([ran("slow_pages", 1, { ms: undefined })]), MONDAY);
    expect(once).toEqual([]);
    const twice = waitingIssues(section([ran("slow_pages", 1, { ms: [4_200] })]), MONDAY);
    expect(twice[0]).toMatchObject({ pages: addresses(1), ms: [4_200] });
  });
});

