// SPEC §2 — the free page card on the report's first screen: the page we would write first, the search it answers, who answers it today,
// and the one field that trades an email address for it (REQ-010 c1). The page is written only once an address is given; once written,
// its first lines open from the card.
//
// The title is model text and reaches the screen only through `renderGenerated`, which returns its label with it, so the card cannot show
// the title and drop the "proposed" label (REQ-093 c2).
import type React from "react";
import { Link } from "lucide-react";
import { FIRST_PAGE_ANCHOR } from "../_problems/cards";
import { NURTURE_MAX_TOUCHES } from "@/lib/config/constants";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { fromStored, renderGenerated } from "@/lib/presentation/generated";
import { firstLinesOf, type FirstLine } from "@/lib/presentation/first-lines";
import { hostFor } from "@/lib/publish/destinations/hosted/label";
import type { FreePageSection } from "@/lib/scan/report";
import type { CanonicalDomain } from "@/lib/scan/domain";
import type { RetryPart } from "@/lib/scan/retry";
import { Num } from "../_address/measured";
import { RetryPartControl } from "../_address/retry-part";
import { leadWords, retryPartWords } from "../_address/words";
import type { WrittenPage } from "../_address/state";

/** This card's retry part, bound rather than inline — see
 *  `ai-answers.tsx` for why the sweep requires it. */
const FREE_PAGE_PART: RetryPart = "free_page";
import { LeadCapture } from "./lead-capture";

/** The Write types a report can offer, in the reader's words (issue 787). */
const FORMAT_LINE: Readonly<Record<string, CopyKey>> = Object.freeze({
  answer_page: "free-page.format.answer_page",
  comparison_page: "free-page.format.comparison_page",
  format_page: "free-page.format.format_page",
  keyword_page: "free-page.format.keyword_page",
});

/** A label and its value on one line. The value cell scrolls rather than breaking a domain mid-token, so it is a tab stop: a pane that
 *  scrolls is reachable by key. It takes the tab stop and not `role="region"`, which would cut it loose from its `dt`. */
function Row(p: { label: string; children: React.ReactNode; className?: string }): React.JSX.Element {
  return (
    <div className={`border-base-300 grid grid-cols-[auto_minmax(0,1fr)] gap-3 border-b py-1.5 ${p.className ?? ""}`}>
      <dt className="text-base-content/70 text-sm">{p.label}</dt>
      <dd className="min-w-0 overflow-x-auto text-end text-sm font-semibold" tabIndex={0}>
        {p.children}
      </dd>
    </div>
  );
}

/** Once written, the page's stored title and first lines in a browser frame,
 *  with the caption that says what they are (owner R26). */
function FirstLines(p: { address: string; title: string; lines: FirstLine[]; label: string }): React.JSX.Element {
  return (
    <figure className="flex min-w-0 flex-col gap-2" data-testid="first-page-preview">
      <div className="mockup-browser border-base-300 bg-base-100 border">
        <div className="mockup-browser-toolbar">
          <div className="input h-auto w-full min-w-0 py-1">
            <span className="min-w-0 font-mono break-all whitespace-normal">{p.address}</span>
          </div>
        </div>
        <div className="border-base-300 flex flex-col gap-2 border-t px-5 py-4">
          <h2 className="text-lg font-bold">{p.title}</h2>
          <p className="text-sm">
            {p.lines.map((line, i) =>
              line.kind === "text" ? (
                line.text
              ) : (
                <span key={i} className="text-base-content/70 inline-flex items-center gap-1 text-xs">
                  <Link size={14} strokeWidth={1.75} aria-hidden />
                  {copy("free-page.source", { source: line.source })}
                </span>
              )
            )}
          </p>
        </div>
      </div>
      <figcaption className="text-base-content/70 text-xs">{copy("free-page.caption")}</figcaption>
      <p className="text-base-content/70 text-xs">{p.label}</p>
    </figure>
  );
}

export function FreePageCard(p: {
  section: FreePageSection;
  scanId: string;
  domain: string;
  written?: WrittenPage;
}): React.JSX.Element {
  const { section } = p;
  const proposed = {
    state: "proposed" as const,
    opportunityId: section.opportunityId,
    title: section.title,
    slug: section.slug,
    offered: true,
  };
  // The free page is a draft the writer stored on the scan; its text is model text.
  const written =
    p.written === undefined
      ? null
      : {
          state: "written" as const,
          pageId: p.scanId,
          title: fromStored("drafts.title", p.written.title),
          slug: section.slug,
          body: fromStored("drafts.body", p.written.markdown),
        };
  const title = renderGenerated(written?.title ?? section.title, written ?? proposed);
  const slug = renderGenerated(section.slug, written ?? proposed);
  // The hosted address the page would go live at, never a path on their own domain (SPEC §5).
  const address = `${hostFor({ label: null, domain: p.domain })}/${slug.text}`;
  const body = written === null ? null : renderGenerated(written.body, written);

  return (
    <section id={FIRST_PAGE_ANCHOR} aria-labelledby="first-page-h" className="card ring-success/40 scroll-mt-20 bg-(--ok-bg) ring-1" data-testid="report-first-page">
      <div className="card-body gap-3 p-5">
        <p className="flex items-center gap-2">
          <span className="text-xs font-bold tracking-widest uppercase">{copy("free-page.title")}</span>
        </p>
        <h2 id="first-page-h" className="line-clamp-1 text-2xl font-bold" title={title.text}>
          {title.text}
        </h2>
        <p className="text-base-content/70 -mt-2 flex min-w-0 flex-wrap gap-x-2 text-xs" data-testid="first-page-address">
          <span className="min-w-0 font-mono break-all whitespace-normal">{address}</span>
          <span>{slug.label}</span>
        </p>
        <dl className="flex flex-col" data-testid="first-page-facts">
          <Row label={copy("free-page.row.target")}>
            <Num phrase>{`“${section.target.keyword}”`}</Num>
          </Row>
          <Row label={copy("free-page.row.searched")}>{copy("free-page.searched.value", { volume: section.target.volume.toLocaleString("en-US") })}</Row>
          <Row label={copy("free-page.row.beats")}>
            {section.beats === null ? <span>{copy("place.report.first-page.rival")}</span> : <Num>{section.beats}</Num>}
          </Row>
          {FORMAT_LINE[section.format] === undefined ? null : (
            <Row label={copy("free-page.row.format")} className="xl:hidden">
              {copy(FORMAT_LINE[section.format]!)}
            </Row>
          )}
        </dl>
        {body === null ? null : (
          <details className="collapse collapse-arrow bg-base-100">
            <summary className="collapse-title text-sm font-semibold">{copy("report.list.read")}</summary>
            <div className="collapse-content">
              <FirstLines address={address} title={title.text} lines={firstLinesOf(body.text)} label={body.label} />
            </div>
          </details>
        )}
        <LeadCapture scanId={p.scanId} heading={copy("free-page.inbox")} consent={copy("free-page.consent", { touches: String(NURTURE_MAX_TOUCHES) })} words={leadWords()} />
      </div>
    </section>
  );
}

/** The phone's first screen: the free page in one row that jumps to its field, gone once an address is sent. It names the stored search
 *  the page answers, not the model's title, so it needs no "proposed" label of its own. */
export function FreePageJump(p: { search: string }): React.JSX.Element {
  return (
    <a
      href="#lead-email"
      className="rounded-box ring-success/40 flex items-center gap-3 bg-(--ok-bg) p-3 ring-1 group-has-[[data-lead-sent]]/report:hidden md:hidden"
      data-testid="first-page-jump"
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-xs font-bold tracking-widest uppercase">{copy("free-page.title")}</span>
        <span className="line-clamp-2 font-bold">{`“${p.search}”`}</span>
      </span>
      <span className="link link-success shrink-0 text-sm font-semibold">{copy("free-page.jump")}</span>
    </a>
  );
}

/** REQ-004 c10/c11: a scan that found no opportunity says so in one
 *  written line rather than showing an empty card. */
export function FreePageAbsent(p: { cutOff?: boolean; domain?: CanonicalDomain } = {}): React.JSX.Element {
  return (
    <section id="first-page" className="card bg-base-100 h-full scroll-mt-20 shadow-(--shadow-card)">
      <div className="card-body gap-3">
        <p className="grow-0 text-sm">{copy("free-page.absent")}</p>
        {/* Only a page the pass's ceiling cut off is offered again: a scan that
            found nothing worth writing has nothing to retry (SPEC §2). This
            part buys nothing — the proposal is derived from measurements
            already paid for — so it is offered whatever the 12¢ still holds
            (issue 715). */}
        {p.cutOff === true && p.domain !== undefined ? (
          <RetryPartControl domain={p.domain} part={FREE_PAGE_PART} words={retryPartWords()} />
        ) : p.cutOff === true ? (
          <div className="card-actions">
            <button type="button" className="btn btn-soft btn-primary btn-sm">
              {copy("control.retry-part")}
            </button>
          </div>
        ) : (
          // Nothing to retry: the way on is the offer at the report's close.
          <a href="#start" className="link link-primary inline-flex min-h-6 items-center self-start text-sm">
            {copy("offer.banner.see")}
          </a>
        )}
      </div>
    </section>
  );
}
