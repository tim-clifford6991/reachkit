// SPEC §2 — the free report's first screen (boards OfferReport, OfferReportTablet, OfferReportPhone): the header row, what buyers see, the
// score strip with its counts, then the free page, the searches, what we do and the price. One DOM order, the phone's; grid areas place
// the four blocks beside each other on a tablet and a desktop. A report that measured nothing draws its score, the free page's ask
// and no price.
import type React from "react";
import { copy } from "@/lib/presentation/copy";
import { shownReading } from "@/lib/scan/shown-score";
import type { FreePageSection, StoredReport } from "@/lib/scan/report";
import { BAND_TONE } from "@/ui/bands";
import { SiteMark } from "@/ui/SiteMark";
import { Ask } from "../../../_offer/asks";
import { dash, Num } from "../_address/measured";
import type { WrittenPage } from "../_address/state";
import { BADGE_TONE, ScoreStrip } from "../_address/verdict";
import type { MissingPage } from "../_problems/model";
import { BuyerCounts } from "./buyers";
import { FreePageAsk, FreePageCard, FreePageJump } from "./free-page";
import { MissingPagesList } from "./missing-pages";
import { PriceCard, Work } from "./pricing";

type Offer = { refused?: React.ComponentProps<typeof PriceCard>["refused"]; taken?: number | null };

/** The mark, the domain, where Google was searched (the title's line carries the date) and the score chip. */
function HeaderRow(p: { report: StoredReport; measurement: string | null; hasLogo: boolean }): React.JSX.Element {
  const shown = shownReading({ verdict: p.report.verdict }, p.report.verdict.measuredAt);
  return (
    <div className="col-span-full flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
      <SiteMark domain={p.report.domain} hasLogo={p.hasLogo} size={32} />
      <span className="min-w-0 font-semibold">
        <Num clamp={p.report.domain}>{p.report.domain}</Num>
      </span>
      {p.measurement === null ? null : <span className="text-base-content/70 text-sm">{p.measurement}</span>}
      {shown.kind === "unmeasured" ? null : (
        <span className={`badge badge-soft ms-auto font-semibold ${BADGE_TONE[BAND_TONE[shown.value.band]]}`}>
          {copy("report.chip", { score: String(shown.value.score) })}
        </span>
      )}
    </div>
  );
}

/** "What Buyers See in Your Market", its marked words set apart, and the line saying what the shown cards checked and when. */
function Title(p: { report: StoredReport; shown: Pick<StoredReport, "aiAnswers" | "presence">; date: string }): React.JSX.Element {
  const mark = copy("report.title.mark");
  const [before = ""] = copy("report.title").split(mark);
  // The first card that measured a search; never "0 searches".
  const count = [p.shown.presence?.measuredSearches, p.shown.aiAnswers?.measuredSearches].find((n) => n !== undefined && n > 0) ?? null;
  return (
    <div className="col-span-full flex min-w-0 flex-wrap items-baseline gap-x-5 gap-y-1">
      <h1 className="text-3xl font-bold md:text-4xl">
        {before}
        <span className="rounded-field text-primary inline-block bg-(--accent-bg) px-1.5 italic">{mark}</span>
      </h1>
      {count === null ? null : <p className="text-base-content/70 min-w-0 text-sm">{copy("report.checked", { domain: p.report.domain, count: String(count), date: p.date })}</p>}
    </div>
  );
}

/** Nothing about the market was read: three dashes that say so, then the free page's ask. */
function NothingMeasured(p: { domain?: string }): React.JSX.Element {
  const labels = [copy("report.unread.ai"), copy("report.unread.google"), copy("report.unread.rivals")];
  return (
    <section aria-labelledby="unread-h" className="col-span-full flex max-w-xl flex-col gap-4" data-testid="report-unread">
      <p className="eyebrow">{copy("report.eyebrow")}</p>
      <h1 id="unread-h" className="text-4xl font-bold">
        {copy("report.unread.title")}
      </h1>
      <p className="text-base-content/70">{copy("report.unread.line")}</p>
      <ul className="grid grid-cols-3 gap-2">
        {labels.map((label) => (
          <li key={label} className="card card-border bg-base-100 flex flex-col gap-1 p-3">
            <span aria-hidden className="text-3xl leading-none">
              <Num unmeasured figure>
                {dash()}
              </Num>
            </span>
            <span className="sr-only">{copy("ai-answers.engine.not-measured")}</span>
            <span className="text-xs font-semibold break-words">{label}</span>
          </li>
        ))}
      </ul>
      <Ask domain={p.domain} />
    </section>
  );
}

/** Whether the scan read nothing a buyer could be shown: neither result card and no searches. */
export function nothingMeasured(report: Pick<StoredReport, "aiAnswers" | "presence">, missing: readonly MissingPage[] | null): boolean {
  return report.aiAnswers === null && report.presence === null && (missing === null || missing.length === 0);
}

export function FirstScreen(p: {
  report: StoredReport;
  /** The result cards as the report shows them: `null` where the market does not stand. */
  shown: Pick<StoredReport, "aiAnswers" | "presence">;
  date: string;
  measurement: string | null;
  hasLogo: boolean;
  rescored?: { on: string; before: number };
  missing: readonly MissingPage[] | null;
  freePage: (FreePageSection & { beats: string | null }) | null;
  written?: WrittenPage;
  /** A customer's site holds the domain, so no free page is written for it. */
  site: boolean;
  startAction: () => Promise<void>;
  offer?: Offer;
  /** The lines that qualify the counts (stale), drawn under the title. */
  underTitle?: React.ReactNode;
}): React.JSX.Element {
  const { report } = p;
  const unread = nothingMeasured(p.shown, p.missing);
  // A report asks for the free first page; a page already written for it stays.
  const written = p.written === undefined || p.freePage === null ? null : { section: p.freePage, page: p.written };
  const domain = p.site ? undefined : report.domain;
  return (
    <>
      <HeaderRow report={report} measurement={p.measurement} hasLogo={p.hasLogo} />
      {unread ? (
        <>
          <NothingMeasured domain={domain} />
          {p.underTitle}
        </>
      ) : (
        <>
          <Title report={report} shown={p.shown} date={p.date} />
          {p.underTitle}
          {/* On a phone the free page's ask comes before the strip, so it is on the first screen under the banner and the navbar. */}
          <div className="col-span-full md:hidden">
            <FreePageJump search={written?.section.target.keyword} />
          </div>
          <ScoreStrip verdict={report.verdict} {...(p.rescored === undefined ? {} : { rescored: p.rescored })} counts={<BuyerCounts ai={p.shown.aiAnswers} presence={p.shown.presence} />} />
          <div className="col-span-full grid min-w-0 gap-5 md:grid-cols-2 md:[grid-template-areas:'page_price'_'list_list'_'tiles_tiles'] xl:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)_minmax(0,23rem)] xl:[grid-template-areas:'page_list_price'_'tiles_tiles_price']">
            <div className="min-w-0 md:[grid-area:page]">
              {written === null ? <FreePageAsk domain={domain} /> : <FreePageCard section={written.section} scanId={report.scanId} domain={report.domain} written={written.page} />}
            </div>
            <div className="min-w-0 md:[grid-area:list]">
              <MissingPagesList pages={p.missing ?? []} freeSearch={written?.section.target.keyword ?? null} />
            </div>
            <div className="min-w-0 md:[grid-area:tiles]">
              <Work className="xl:grid-cols-4" />
            </div>
            <div id="start" className="min-w-0 md:[grid-area:price]">
              <PriceCard startAction={p.startAction} refused={p.offer?.refused} taken={p.offer?.taken} />
            </div>
          </div>
        </>
      )}
    </>
  );
}
