// BUILD §4.1 — the report, whole (SPEC §2 *User gets*, DESIGN *Report order*).
//
// The first screen sells (`_modules/first-screen.tsx`); below it, what we read the business as, the two result cards, the fixes, the
// method and the offer card at the close. At most one notice and one control (or none). Nothing here branches on payment, session or tier:
// one page is free and the rest are named for a customer, and nothing is blurred. A section the scan could not produce is a named absent
// section with one written line, never an empty card or a spinner.
import type React from "react";
import { CircleAlert, Wrench } from "lucide-react";
import { Surface } from "@/ui/layout";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import type { ScoreFactorName } from "@/lib/measure/score";
import { COUNTRIES, isCountry, isLanguage, measuredLocale } from "@/lib/locale/locales";
import { countryOfDomain } from "@/lib/locale/read";
import { localeOfReport, stillReading, type StoredReport } from "@/lib/scan/report";
import type { CanonicalDomain } from "@/lib/scan/domain";
import type { CorrectionOffer } from "@/lib/market/coherence/offer";
import { AiAnswersAbsent, AiAnswersCard } from "../_modules/ai-answers";
import { GooglePresenceAbsent, GooglePresenceCard } from "../_modules/google-presence";
import { beatsOf } from "@/lib/opportunities/free-page";
import { PricingCard } from "../_modules/pricing";
import { FirstScreen, nothingMeasured } from "../_modules/first-screen";
import { CheckCards, fixesOf, problemFailed, ProblemCards } from "../_problems/cards";
import { reportChecksOf } from "../_problems/checks";
import { MethodSections } from "../_problems/method";
import { answerReadersOf, cardsOf, missingPagesOf, PROBLEM_ORDER, type ProblemCard, type ProblemName } from "../_problems/model";
import { unblockLines } from "../_problems/unblock";
import type { AddressControl, AddressNotice, WrittenPage } from "./state";
import { ReadAsBlock, type ReadAsChip } from "./verdict";
import { rescoredOf } from "./rescored";
import { RescanControl } from "./rescan";
import { startReportCheckout } from "./checkout";
import { StillReading } from "./still-reading";
import { kindAndIndustry, whereLine } from "./read-as";
import { readAsWords, rescanWords } from "./words";
import { writePageDate } from "@/lib/publish/render/byline";
import type { BusinessUnderstanding } from "@/lib/business/types";
import { profileOfReport, understandBusiness } from "@/lib/business/understanding";
import { BuyersSection } from "../_modules/buyers";
import { TIMING } from "@/lib/config/constants";
import { BOT_PROTECTION, HOME_TIMEOUT } from "@/lib/measure/challenge";
// #103: the category has one home — the market the profile inferred.
// `categoryOf` is the one derivation of it, and the screen reads it here
// rather than from a second member the blob used to carry.
import { categoryOf, cutByCeiling, marketStands, trainingOptOutOf } from "@/lib/scan/sections";
import { nextFreeScanAt } from "@/lib/scan/free-scan-offer";

/** The report is read in English, whatever it was measured in (SPEC §6,
 *  owner 2026-10-15, issue 1443), so the names of countries and languages
 *  are written in that one locale; its dates read as every public page
 *  writes one, "19 Oct 2026". */
const REPORT_TAG = "en-US";

/** The factor's own name, for the notice line that lists what was not
 *  measured. The same three keys the verdict strip's own missing-factor
 *  lines resolve — one name per factor, one home. */
const FACTOR_NAME_KEY: Readonly<Record<ScoreFactorName, CopyKey>> =
  Object.freeze({
    foundations: "verdict.factor.foundations",
    answerability: "verdict.factor.answerability",
    presence: "verdict.factor.presence",
  });

/** The drivers the pass could not measure, named in the notice's own slot.
 *  The separator is `", "` and is not a sentence — the artboard draws
 *  "and", which is the owner's to say. */
function incompleteLine(unmeasured: readonly ScoreFactorName[]): string {
  return copy("notice.incomplete", {
    what: unmeasured.map((factor) => copy(FACTOR_NAME_KEY[factor])).join(", "),
  });
}

/** The label of the control that answers a notice, so the panel and the
 *  standalone button cannot name the same action two different ways. */
function controlLabel(control: AddressControl & { kind: "rescan" }): string {
  return copy(control.because === "incomplete" ? "control.rescan-incomplete" : "control.rescan-age");
}

/** REQ-001 c14: the notice carries the sentence and the one control that
 *  answers it together. `role="alert"` keeps it announced once. */
function IncompleteNotice(p: {
  domain: CanonicalDomain;
  unmeasured: readonly ScoreFactorName[];
  control: AddressControl & { kind: "rescan" };
}): React.JSX.Element {
  return (
    <div role="alert" className="alert alert-warning flex flex-wrap">
      <CircleAlert size={20} strokeWidth={1.75} aria-hidden />
      <span className="min-w-0 flex-1">{incompleteLine(p.unmeasured)}</span>
      {/* **It measures** (#935). This was a `<button type="button">` with
          no handler until SPEC §1's line of 2026-09-20 named it — the one
          control that answers this notice, drawn and doing nothing. */}
      <RescanControl
        domain={p.domain}
        label={controlLabel(p.control)}
        incomplete={p.control.because === "incomplete"}
        testId="report-rescan-notice"
        words={rescanWords()}
      />
    </div>
  );
}

/** A total switch: at most one line, ever, and `null` is an arm rather
 *  than a missing value. Every line takes the warning tone. */
function noticeOf(notice: AddressNotice): string {
  switch (notice.kind) {
    // The list is a non-empty tuple (`state.ts`), so `{what}` is never
    // filled with the empty string: `resolve.ts` sends `null` instead of
    // an empty `incomplete` (#541).
    case "incomplete":
      return incompleteLine(notice.unmeasured);
    case "site_unreadable":
      return copy("notice.site-unreadable");
    case "bot_protected":
      return copy("notice.bot-protected");
    // Issue 898: the site read and its market did not.
    case "market_unread":
      return copy("notice.market-unread");
    case "measurement_failed":
      return copy("notice.measurement-failed");
    case "correction_failed":
      return copy("notice.correction-failed");
    default: {
      const exhaustive: never = notice;
      return exhaustive;
    }
  }
}

/** Issue 1449: a home page that did not answer in time is a page that
 *  couldn't be read, as one behind bot protection is. */
function homeUnread(report: StoredReport): boolean {
  return report.onPage.kind === "unmeasured" && (report.onPage.because === BOT_PROTECTION || report.onPage.because === HOME_TIMEOUT);
}

/** Whether the report was measured in D66's default because nothing of the
 *  site was read. A report stored before the marker is read the same way
 *  from what it holds: its market read from search, its home unread, and no
 *  locale, on an address that names no country. */
function guessedLocale(report: StoredReport): boolean {
  if (report.locale !== undefined) return report.locale.basis === "default";
  return report.marketFrom === "search" && homeUnread(report) && countryOfDomain(report.domain) === null;
}

/**
 * SPEC §2 (owner, 2026-10-10, issue 1387): where bot protection kept the
 * reader off the site's own pages and its market was read from its listing
 * in search, the report says so in one line. Where the pages were read and
 * only their profile did not come back (issue 1450), the line says just
 * where the market was read from. Nothing is drawn otherwise.
 */
function MarketFromSearchLine(p: { report: StoredReport }): React.JSX.Element | null {
  if (p.report.marketFrom !== "search" || p.report.market.kind === "unmeasured") return null;
  const blocked = homeUnread(p.report);
  return (
    <p className="col-span-full text-sm text-base-content/70" data-testid="report-market-from-search">
      {copy(blocked ? "report.market.from-search" : "report.market.from-listing")}
    </p>
  );
}

/**
 * SPEC §2 (owner, 2026-10-15, issue 1440): while the searches a free scan
 * left unread are read in the background, the report says how many, briefly,
 * and refreshes itself when they are done. Nothing is drawn otherwise.
 */
function FinishingReadsLine(p: { report: StoredReport }): React.JSX.Element | null {
  const searches = stillReading(p.report, new Date());
  if (searches === null || p.report.finishingReads == null) return null;
  const count = String(searches);
  const line = copy(searches === 1 ? "report.finishing-reads.one" : "report.finishing-reads", { count });
  const untilMs = new Date(p.report.finishingReads.since).getTime() + TIMING.finishReadsNoticeS * 1000;
  return <StillReading line={line} untilMs={untilMs} scanId={p.report.scanId} />;
}

/**
 * SPEC §2 (issue 1481): a report the deployed code would read differently,
 * and that the re-score has not rewritten yet, says when it was read and
 * that the reading has changed since. Never silently stale.
 */
function ReadsDifferentlyLine(p: { report: StoredReport; shown: boolean }): React.JSX.Element | null {
  if (!p.shown) return null;
  const readOn = writePageDate(new Date(p.report.rescoredAt ?? p.report.verdict.measuredAt), null);
  return (
    <p className="col-span-full text-sm text-base-content/70" data-testid="report-reads-differently">
      {copy("report.reads-differently", { date: readOn })}
    </p>
  );
}

/**
 * SPEC §6 (owner D66, issue 1311): where the site said a country or a
 * language ReachKit does not measure yet, the report was measured in the
 * nearest supported country in English, and says so in one line. A country
 * or language on the list is never called unmeasured: a supported country
 * read in another language, or a supported language read in a country that
 * does not use it, names that pair and what is measured instead. Nothing is
 * drawn for a report measured in what its site said.
 */
function MeasuredInLine(p: { report: StoredReport }): React.JSX.Element | null {
  if (!marketStands(p.report)) return null;
  const fellBack = p.report.locale?.fellBack;
  const guessed = guessedLocale(p.report);
  if (fellBack === undefined && !guessed) return null;
  const measured = measuredLocale(p.report);
  const tag = REPORT_TAG;
  const countries = new Intl.DisplayNames(tag, { type: "region" });
  const languages = new Intl.DisplayNames(tag, { type: "language" });
  const named = (code: string, names: Intl.DisplayNames): string => {
    try {
      return names.of(code) ?? code;
    } catch {
      return code;
    }
  };
  const where = { country: named(measured.country, countries), language: named(measured.language, languages) };
  const line = (text: string): React.JSX.Element => (
    <p className="col-span-full text-sm text-base-content/70" data-testid="report-measured-in">
      {text}
    </p>
  );
  // The one "Not your market?" offer stays the verdict strip's correction.
  if (guessed) {
    const listing = p.report.locale?.listingReads;
    const guess = copy("report.locale.guessed", where);
    return line(listing === undefined ? guess : `${guess} ${copy("report.locale.listing-reads", { country: named(listing, countries) })}`);
  }
  if (fellBack === undefined) return null;
  if (isCountry(fellBack.country)) {
    return line(
      copy("report.locale.country-read-as", {
        ...where,
        readLanguage: named(fellBack.language ?? measured.language, languages),
        readCountry: named(fellBack.country, countries),
        ownLanguage: named(COUNTRIES[fellBack.country].language, languages),
      })
    );
  }
  const country = fellBack.country === null ? null : named(fellBack.country, countries);
  const language = fellBack.language === null || isLanguage(fellBack.language) ? null : named(fellBack.language, languages);
  if (country === null && language === null) {
    if (!isLanguage(fellBack.language) || fellBack.language === measured.language) return null;
    return line(
      copy("report.locale.pair-fell-back", {
        ...where,
        readLanguage: named(fellBack.language, languages),
        readCountry: where.country,
        ownLanguage: named(COUNTRIES[measured.country].language, languages),
      })
    );
  }
  const unmeasured = country !== null && language !== null ? copy("report.locale.site.pair", { country, language }) : (country ?? language ?? "");
  return line(copy("report.locale.fell-back", { ...where, unmeasured }));
}

/** A site that declares other markets is told one is measured, and where
 *  another is chosen; nothing is drawn for a site that declares none. */
function AlsoServesLine(p: { report: StoredReport }): React.JSX.Element | null {
  const n = p.report.locale?.alsoServes?.length ?? 0;
  if (n === 0) return null;
  return (
    <p className="col-span-full text-sm text-base-content/70" data-testid="report-also-serves">
      {n === 1 ? copy("report.locale.also-serves.one") : copy("report.locale.also-serves", { n: String(n) })}
    </p>
  );
}

/** SPEC §2's measurement line for a report measured outside US Google in
 *  English (D66), or in the town its site serves (D67, issue 1441), whose
 *  search volumes are the country's (issue 1480); `null`
 *  for one measured in the United States in English, whose line is
 *  unchanged. */
function measurementLine(report: StoredReport): string | null {
  if (report.locale === undefined) return null;
  const measured = measuredLocale(report);
  const tag = REPORT_TAG;
  const place = report.locale.place?.name;
  if (place !== undefined && place !== "") {
    return copy("report.measurement.place", {
      place,
      language: new Intl.DisplayNames(tag, { type: "language" }).of(measured.language) ?? measured.language,
      country: new Intl.DisplayNames(tag, { type: "region" }).of(measured.country) ?? measured.country,
    });
  }
  if (measured.country === "US" && measured.language === "en") return null;
  return copy("report.measurement.in", {
    country: new Intl.DisplayNames(tag, { type: "region" }).of(measured.country) ?? measured.country,
    language: new Intl.DisplayNames(tag, { type: "language" }).of(measured.language) ?? measured.language,
  });
}

function NoticeLine(p: { notice: AddressNotice | null }): React.JSX.Element | null {
  if (p.notice === null) return null;
  return (
    <div role="alert" className="alert alert-warning">
      <CircleAlert size={20} strokeWidth={1.75} aria-hidden />
      <span>{noticeOf(p.notice)}</span>
    </div>
  );
}

/**
 * Exactly one control, or none, and never a second alongside it — and
 * since #935 the one that is drawn acts.
 *
 * A total switch, with two arms that draw nothing and say why:
 *
 * **`none`** is the arm `resolve.ts` chooses when there is nothing to
 * offer, and has always drawn nothing.
 *
 * **`correction_retry`** draws nothing *here*, and this is the ruling's
 * "act or are not drawn" taken at its word rather than a gap. That arm is
 * reached only when `correctionRetryOffered` is true, which is
 * `correction.retryOffered && offer.offered` — and an offer that stands is
 * exactly the condition under which the verdict strip above is already
 * rendering `CategoryCorrection`, a working control that submits the
 * corrected market and follows the rerun. Drawing a second button beside
 * it would be the one thing REQ-001 c16 forbids outright: two controls
 * that start a measurement on one screen. The retry a reader needs is on
 * the screen, in the place the correction was offered from.
 *
 * **`rescan` and `retry`** are the same act — measure this domain again —
 * so both go through `RescanControl`, which posts to the same door the
 * landing field uses. They differ in one word and in whether the start
 * says it is answering an incomplete report.
 */
function ControlButton(p: { domain: CanonicalDomain; control: AddressControl }): React.JSX.Element | null {
  const control = p.control;
  switch (control.kind) {
    case "none":
    case "correction_retry":
      return null;
    case "rescan":
      return (
        <div>
          <RescanControl
            domain={p.domain}
            label={controlLabel(control)}
            incomplete={control.because === "incomplete"}
            testId="report-rescan"
            words={rescanWords()}
          />
        </div>
      );
    case "retry":
      return (
        <div>
          <RescanControl domain={p.domain} label={copy("control.retry")} incomplete={false} testId="report-retry" words={rescanWords()} />
        </div>
      );
    default: {
      const exhaustive: never = control;
      return exhaustive;
    }
  }
}

/** The lines a problem's fix carries — the paste arm's, and no other. */
function pasteLinesOf(cards: readonly ProblemCard[], problem: ProblemName): readonly string[] | undefined {
  const fix = cards.find((card) => card.problem === problem)?.fix;
  return fix?.kind === "paste" ? fix.lines : undefined;
}

/** What the scan read the business as, one badge each: what it is, who
 *  buys, where, and the market it was measured in. A field nothing was read
 *  for draws no badge. */
function readAsOf(report: StoredReport, understanding: BusinessUnderstanding | null): ReadAsChip[] {
  const words = readAsWords();
  const what = kindAndIndustry(words, understanding?.kind, categoryOf(report.market));
  const where = understanding === null ? null : whereLine(words, understanding.where);
  const measured = measuredLocale(report);
  const locale = copy("report.read.as.locale", {
    language: new Intl.DisplayNames(REPORT_TAG, { type: "language" }).of(measured.language) ?? measured.language,
    country: new Intl.DisplayNames(REPORT_TAG, { type: "region" }).of(measured.country) ?? measured.country,
  });
  return [
    ...(what === null ? [] : [{ kind: "what" as const, text: what }]),
    ...(understanding?.buyers[0] === undefined ? [] : [{ kind: "buyer" as const, text: understanding.buyers[0] }]),
    ...(where === null ? [] : [{ kind: "where" as const, text: where }]),
    { kind: "measured" as const, text: locale },
  ];
}

export function ReportView(p: {
  state: {
    report: StoredReport;
    notice: AddressNotice | null;
    control: AddressControl;
    correction: CorrectionOffer;
    readsDifferently?: boolean;
    writtenPage?: WrittenPage;
    hasLogo?: boolean;
  };
  offer?: Pick<NonNullable<Parameters<typeof PricingCard>[0]>, "refused" | "taken">;
}): React.JSX.Element {
  const { report, notice, control, correction } = p.state;
  const measuredOn = writePageDate(report.verdict.measuredAt, null);
  const stands = marketStands(report);
  const rescored = rescoredOf(report);
  const cards = cardsOf(report, unblockLines(report.blockedAgents));
  const cutOff = cutByCeiling(report);
  const aiAnswers = stands ? report.aiAnswers : null;
  const presence = stands ? report.presence : null;
  const missingPages = missingPagesOf(report);
  const unread = nothingMeasured({ aiAnswers, presence }, missingPages);
  // The first one or two found problems stand open under the result cards; with no result cards, every find is one open block.
  const top = unread ? [] : cards.filter(problemFailed).slice(0, 2);
  const fixes = fixesOf(cards.filter((card) => !top.includes(card)), reportChecksOf(report));
  const opensOn = writePageDate(nextFreeScanAt(report), null);
  const profile = profileOfReport(report);
  const understanding =
    profile === null ? null : understandBusiness({ domain: report.domain, profile, locale: measuredLocale(report) });
  // Issue #785: Start buys from this report, so its scan is the checkout's origin and the site is provisioned on this domain.
  const start = startReportCheckout.bind(null, report.domain, report.scanId);
  // An old report's Scan Again answers no notice, so it sits quiet in the header row rather than costing a row above it.
  const ageInHeader = !unread && notice === null && control.kind === "rescan" && control.because === "age";

  return (
    // A screen root with its three band arms declared: one column compact, two from medium, nothing more at wide.
    <Surface
      arms={{
        compact: { kind: "columns", count: 1 },
        medium: { kind: "columns", count: 2 },
        wide: { kind: "same-as-below" },
      }}
    >
      {/* `<main>` spans the arm's tracks and its rows sit on them by `grid-cols-subgrid`; `contents` would leave no border box for the
          overflow check. `group/report` lets the phone's jump row leave once an address is sent. */}
      <main className="group/report col-span-full grid grid-cols-subgrid gap-y-5">
        {/* REQ-001 c14: the notice and the one control that answers it sit together, drawn only when there is one, so an empty row costs
            the fold nothing. A report that measured nothing says so in its title, so it has no row here. */}
        {unread || (notice === null && (control.kind === "none" || control.kind === "correction_retry" || ageInHeader)) ? null : (
        <div className="col-span-full flex flex-col gap-3">
          {notice !== null && notice.kind === "incomplete" && control.kind === "rescan" ? (
            <IncompleteNotice domain={report.domain} unmeasured={notice.unmeasured} control={control} />
          ) : (
            <>
              <NoticeLine notice={notice} />
              <ControlButton domain={report.domain} control={control} />
              {notice?.kind === "incomplete" && control.kind === "none" ? (
                <p className="text-base-content/70 text-sm">{copy("report.unread.after.closed", { date: opensOn })}</p>
              ) : null}
            </>
          )}
        </div>
        )}

        <FirstScreen
          report={report}
          shown={{ aiAnswers, presence }}
          date={measuredOn}
          measurement={stands ? (measurementLine(report) ?? copy("report.measurement")) : null}
          correction={correction}
          hasLogo={p.state.hasLogo === true}
          {...(rescored === null ? {} : { rescored: { on: writePageDate(rescored.at, null), before: rescored.before } })}
          missing={missingPages}
          freePage={report.freePage === null ? null : { ...report.freePage, beats: beatsOf(report) }}
          written={p.state.writtenPage}
          cutOff={cutOff}
          control={control}
          opensOn={opensOn}
          startAction={start}
          offer={p.offer}
          rescan={ageInHeader ? <RescanControl domain={report.domain} label={copy("control.rescan-age")} incomplete={false} variant="ghost" testId="report-rescan" words={rescanWords()} /> : null}
          underTitle={
            <>
              <FinishingReadsLine report={report} />
              <ReadsDifferentlyLine report={report} shown={p.state.readsDifferently === true} />
            </>
          }
        />

        <p className="eyebrow col-span-full">{copy("report.rest.eyebrow")}</p>
        <ReadAsBlock
          readAs={readAsOf(report, understanding)}
          independent={copy("report.independent", { company: understanding?.name ?? report.domain })}
          notes={
            <>
              <MeasuredInLine report={report} />
              <AlsoServesLine report={report} />
              <MarketFromSearchLine report={report} />
            </>
          }
        />

        {/* Issue 715: an absent card carries the address its retry posts
            to; the route asks `retryOffer` again from the row's own facts. */}
        {unread ? null : (
        <BuyersSection>
          {aiAnswers === null ? (
            <AiAnswersAbsent cutOff={cutOff} domain={report.domain} />
          ) : (
            <AiAnswersCard section={aiAnswers} serps={report.serps} language={localeOfReport(report).language} />
          )}
          {presence === null ? (
            <GooglePresenceAbsent cutOff={cutOff} domain={report.domain} />
          ) : (
            <GooglePresenceCard section={presence} />
          )}
        </BuyersSection>
        )}

        {top.length === 0 ? null : (
          <section className="col-span-full flex min-w-0 flex-col gap-3" data-testid="report-top-fixes">
            <h2 className="text-xl font-bold">{copy("problem.top.title")}</h2>
            <ProblemCards cards={top} firstPage={report.freePage !== null} />
          </section>
        )}

        {/* What holds you back (#1068): the problems as cards, then SPEC
            §9's checks as one list (#570), each only where the scan found it;
            the checks that could not run are one line under the list. Closed under its
            own name since issue 1328: daisyUI `collapse` on a `details`, so
            it is in the first response and opens with no script. */}
        {fixes.line === null ? null : (
        <details id="holds" open={unread} className="collapse collapse-arrow card-border bg-base-100 col-span-full scroll-mt-20" data-testid="report-problems">
          <summary className="collapse-title">
            <div className="flex items-center gap-3">
              <span aria-hidden className="rounded-field text-primary grid size-9 shrink-0 place-items-center bg-(--accent-bg)">
                <Wrench className="size-5" strokeWidth={1.75} />
              </span>
              <div className="min-w-0">
                <h2 className="text-xl font-bold">{copy(unread ? "report.unread.found" : "problem.section.title")}</h2>
                <p className="text-base-content/70 text-sm font-normal">{fixes.line}</p>
              </div>
            </div>
          </summary>
          <div className="collapse-content flex min-w-0 flex-col gap-3">
            <ProblemCards cards={fixes.cards} firstPage={report.freePage !== null} />
            <CheckCards cards={fixes.checks} notRun={unread ? null : fixes.notRun} />
          </div>
        </details>
        )}
        {/* The method: one section per problem, each closed, where each problem
            card's link lands — following one opens the section it is in. */}
        <div className="col-span-full">
          <MethodSections
            for={PROBLEM_ORDER}
            lines={{ blocked_readers: pasteLinesOf(cards, "blocked_readers") }}
            readers={{
              snippetPages: answerReadersOf(report).snippetPages,
              trainingOptOut: trainingOptOutOf(report.robots),
            }}
          />
        </div>

        {/* The offer card at the close, `/pricing`'s own; its phone bar is the first screen's. None where nothing was measured. */}
        {unread ? null : (
          <div className="col-span-full">
            <PricingCard startAction={start} {...p.offer} firstPage={report.freePage !== null} bar={false} />
          </div>
        )}
      </main>
    </Surface>
  );
}
