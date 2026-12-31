// BUILD §4.1 — the report, whole (SPEC §2 *User gets*, DESIGN *Report order*).
//
// The first screen sells (`_modules/first-screen.tsx`); below it, what we read the business as, the competitor table, the fixes, the
// method and the offer card at the close. At most one notice and one control (or none). Nothing here branches on payment, session or tier:
// one page is free and the rest are named for a customer, and nothing is blurred. A section the scan could not produce is a named absent
// section with one written line, never an empty card or a spinner.
import type React from "react";
import { CircleAlert } from "lucide-react";
import { Surface } from "@/ui/layout";
import { flowOpen, turned } from "@/lib/free-page/turn";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import type { ScoreFactorName } from "@/lib/measure/score";
import { isCountry, isLanguage, localeOf, measuredLocale, measuredPair } from "@/lib/locale/locales";
import { countryOfDomain } from "@/lib/locale/read";
import { localeOfReport, type StoredReport } from "@/lib/scan/report";
import type { CanonicalDomain } from "@/lib/scan/domain";
import { AiAnswersAbsent, AiAnswersDetail } from "../_modules/ai-answers";
import { GooglePresenceAbsent, GooglePresenceDetail } from "../_modules/google-presence";
import { beatsOf } from "@/lib/opportunities/free-page";
import { PricingCard } from "../_modules/pricing";
import { FirstScreen, nothingMeasured } from "../_modules/first-screen";
import { fixesOf, FixRows } from "../_problems/cards";
import { reportChecksOf } from "../_problems/checks";
import { MethodSections } from "../_problems/method";
import { answerReadersOf, cardsOf, missingPagesOf, PROBLEM_ORDER, type ProblemCard, type ProblemName } from "../_problems/model";
import { unblockLines } from "../_problems/unblock";
import type { AddressControl, AddressNotice, ShownCorrection, WrittenPage } from "./state";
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
import { BuyersSection, BuyersTable } from "../_modules/buyers";
import { TIMING } from "@/lib/config/constants";
import { BOT_PROTECTION, HOME_TIMEOUT } from "@/lib/measure/challenge";
// The category has one home — the market the profile inferred. `categoryOf` is the one derivation
// of it, and the screen reads it here.
import { categoryOf, marketStands, trainingOptOutOf } from "@/lib/scan/sections";
import type { RetryPart } from "@/lib/scan/retry";
import { nextFreeScanAt } from "@/lib/scan/free-scan-offer";

/** The report is read in English, whatever it was measured in (SPEC §6), so the names of countries
 * and languages are written in that one locale; its dates read as every public page writes one,
 * "19 Oct 2026". */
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

/** The notice carries the sentence and the one control that answers it together. `role="alert"`
 * keeps it announced once. */
function IncompleteNotice(p: {
  domain: CanonicalDomain;
  unmeasured: readonly ScoreFactorName[];
  control: AddressControl & { kind: "rescan" };
}): React.JSX.Element {
  return (
    <div role="alert" className="alert alert-warning flex flex-wrap">
      <CircleAlert size={20} strokeWidth={1.75} aria-hidden />
      <span className="min-w-0 flex-1">{incompleteLine(p.unmeasured)}</span>
      {/* **It measures**. This is the one control that answers this notice (SPEC §1). */}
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
    // The list is a non-empty tuple (`state.ts`), so `{what}` is never filled with the empty
    // string: `resolve.ts` sends `null` instead of an empty `incomplete`.
    case "incomplete":
      return incompleteLine(notice.unmeasured);
    case "site_unreadable":
      return copy("notice.site-unreadable");
    case "bot_protected":
      return copy("notice.bot-protected");
    // The site read and its market did not.
    case "market_unread":
      return copy("notice.market-unread");
    case "market_not_named":
      return copy("notice.market-not-named");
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

/** A home page that did not answer in time is a page that couldn't be read, as one behind bot
 * protection is. */
function homeUnread(report: StoredReport): boolean {
  return report.onPage.kind === "unmeasured" && (report.onPage.because === BOT_PROTECTION || report.onPage.because === HOME_TIMEOUT);
}

/** Whether the report was measured in the default locale because nothing of the site was read. A
 * report stored before the marker is read the same way from what it holds: its market read from
 * search, its home unread, and no locale, on an address that names no country. */
function guessedLocale(report: StoredReport): boolean {
  if (report.locale !== undefined) return report.locale.basis === "default";
  return report.marketFrom === "search" && homeUnread(report) && countryOfDomain(report.domain) === null;
}

/**
 * SPEC §2: where bot protection kept the reader off the site's own pages and its market was read
 * from its listing in search, the report says so in one line. Where the pages were read and only
 * their profile did not come back, the line says just where the market was read from. Nothing is
 * drawn otherwise.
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
 * SPEC §2: while the searches a free scan left unread are read in the background, the report says
 * how many, briefly, and refreshes itself when they are done. Nothing is drawn otherwise.
 */
function FinishingReadsLine(p: { report: StoredReport }): React.JSX.Element | null {
  // Drawn whenever the marker stands, as the copy is shared; the browser shows it only inside its window and the job clears it.
  if (p.report.finishingReads == null) return null;
  const searches = p.report.finishingReads.searches;
  const count = String(searches);
  const line = copy(searches === 1 ? "report.finishing-reads.one" : "report.finishing-reads", { count });
  const untilMs = new Date(p.report.finishingReads.since).getTime() + TIMING.finishReadsNoticeS * 1000;
  return <StillReading line={line} untilMs={untilMs} scanId={p.report.scanId} />;
}

/**
 * SPEC §2: a report measured in a town it would no longer be measured in says when it was read
 * and that the reading has changed since.
 */
function ReadsDifferentlyLine(p: { report: StoredReport; shown: boolean }): React.JSX.Element | null {
  if (!p.shown) return null;
  const readOn = writePageDate(new Date(p.report.rescoredAt ?? p.report.verdict.measuredAt), "UTC");
  return (
    <p className="col-span-full text-sm text-base-content/70" data-testid="report-reads-differently">
      {turned("report.reads-differently", { date: readOn })}
    </p>
  );
}

/**
 * SPEC §6: where the site said a country or a language ReachKit does not measure yet, the report
 * was measured in the nearest supported country in English, and says so in one line. A country or
 * language on the list is never called unmeasured: a supported country read in another language, or
 * a supported language read in a country that does not use it, names that pair and what is measured
 * instead. Nothing is drawn for a report measured in what its site said.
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
      turned("report.locale.country-read-as", {
        ...where,
        readLanguage: named(fellBack.language ?? measured.language, languages),
        readCountry: named(fellBack.country, countries),
        ownLanguage: named(measuredPair(fellBack.country, fellBack.language ?? measured.language).language, languages),
      })
    );
  }
  const country = fellBack.country === null ? null : named(fellBack.country, countries);
  const language = fellBack.language === null || isLanguage(fellBack.language) ? null : named(fellBack.language, languages);
  if (country === null && language === null) {
    if (!isLanguage(fellBack.language) || fellBack.language === measured.language) return null;
    const read = { ...where, readLanguage: named(fellBack.language, languages) };
    // Measured in the country's own language, though its pages can be in the site's.
    if (localeOf(measured.country, fellBack.language) !== null) return line(copy("report.locale.pair-offered", read));
    return line(copy("report.locale.pair-fell-back", { ...read, readCountry: where.country, ownLanguage: named(measuredPair(measured.country).language, languages) }));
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

/** SPEC §2's measurement line for a report measured outside US Google in English, or in the town
 * its site serves, whose search volumes are the country's; `null` for one measured in the United
 * States in English, whose line is unchanged. */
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
 * Exactly one control, or none, and never a second alongside it — and the one that is drawn acts.
 *
 * A total switch, with two arms that draw nothing and say why:
 *
 * **`none`** is the arm `resolve.ts` chooses when there is nothing to
 * offer, and has always drawn nothing.
 *
 * **`correction_retry`** draws nothing *here*: a control acts or is not drawn. That arm is reached
 * only when `correctionRetryOffered` is true, which is `correction.retryOffered && offer.offered` —
 * and an offer that stands is exactly the condition under which the verdict strip above is already
 * rendering `CategoryCorrection`, a working control that submits the corrected market and follows
 * the rerun. Drawing a second button beside it would put two controls that start a measurement on
 * one screen. The retry a reader needs is on the screen, in the place the correction was offered
 * from.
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
    correction: ShownCorrection;
    readsDifferently?: boolean;
    writtenPage?: WrittenPage;
    hasLogo?: boolean;
    site?: boolean;
    retryParts?: readonly RetryPart[];
  };
  offer?: Pick<NonNullable<Parameters<typeof PricingCard>[0]>, "refused" | "taken">;
}): React.JSX.Element {
  const { report, notice } = p.state;
  // Once the free page is open no visitor has a report measured again: nothing offers it, and no date is promised for it.
  const closed = flowOpen();
  const control: AddressControl = closed ? { kind: "none" } : p.state.control;
  const correction: ShownCorrection = closed ? { offered: false, because: "used" } : p.state.correction;
  const measuredOn = writePageDate(report.verdict.measuredAt, "UTC");
  const stands = marketStands(report);
  const rescored = rescoredOf(report);
  const cards = cardsOf(report, unblockLines(report.blockedAgents));
  const retry = (part: RetryPart): CanonicalDomain | undefined => (!closed && p.state.retryParts?.includes(part) === true ? report.domain : undefined);
  const aiAnswers = stands ? report.aiAnswers : null;
  const presence = stands ? report.presence : null;
  const missingPages = missingPagesOf(report);
  const unread = nothingMeasured({ aiAnswers, presence }, missingPages);
  // A page we write is a row of the first screen's list, so it is not a fix here.
  const fixes = fixesOf(cards.filter((card) => card.fix.kind !== "we_write"), reportChecksOf(report));
  // No free scan opens for a site's domain, so no date is promised.
  const opensOn = p.state.site === true || closed ? null : writePageDate(nextFreeScanAt(report), "UTC");
  const profile = profileOfReport(report);
  const understanding =
    profile === null ? null : understandBusiness({ domain: report.domain, profile, locale: measuredLocale(report) });
  // Start buys from this report, so its scan is the checkout's origin and the site is provisioned on this domain.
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
          overflow check. `group/report` lets the phone's jump row leave once an address is sent. A new report resets every control, so
          a rerun one of them followed does not outlive its answer. */}
      <main key={report.scanId} className="group/report col-span-full grid grid-cols-subgrid gap-y-5">
        {/* The notice and the one control that answers it sit together, drawn only when there is
            one, so an empty row costs the fold nothing. A report that measured nothing has its
            control under its title, so its row is the cause alone. */}
        {notice === null && (unread || control.kind === "none" || control.kind === "correction_retry" || ageInHeader) ? null : (
        <div className="col-span-full flex flex-col gap-3">
          {unread ? (
            <NoticeLine notice={notice} />
          ) : notice !== null && notice.kind === "incomplete" && control.kind === "rescan" ? (
            <IncompleteNotice domain={report.domain} unmeasured={notice.unmeasured} control={control} />
          ) : (
            <>
              <NoticeLine notice={notice} />
              <ControlButton domain={report.domain} control={control} />
              {notice?.kind === "incomplete" && control.kind === "none" && opensOn !== null ? (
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
          correctionSaid={notice?.kind === "correction_failed"}
          hasLogo={p.state.hasLogo === true}
          {...(rescored === null ? {} : { rescored: { on: writePageDate(rescored.at, "UTC"), before: rescored.before } })}
          missing={missingPages}
          freePage={report.freePage === null ? null : { ...report.freePage, beats: beatsOf(report) }}
          written={p.state.writtenPage}
          retryFreePage={retry("free_page")}
          control={control}
          opensOn={opensOn}
          site={p.state.site === true}
          startAction={start}
          offer={p.offer}
          rescan={ageInHeader ? <RescanControl domain={report.domain} label={copy("control.rescan-age")} incomplete={false} variant="ghost" testId="report-rescan" words={rescanWords()} /> : null}
          underTitle={
            <>
              <FinishingReadsLine report={report} />
              <ReadsDifferentlyLine report={report} shown={p.state.readsDifferently === true && p.state.site !== true} />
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

        {/* An absent part carries the address its retry posts to, only where `retryOffer` stands; the route asks it again. */}
        {unread ? null : (
          <BuyersSection>
            <BuyersTable ai={aiAnswers} presence={presence} />
            {aiAnswers === null ? (
              <AiAnswersAbsent retry={retry("ai_answers")} />
            ) : (
              <AiAnswersDetail section={aiAnswers} serps={report.serps} language={localeOfReport(report).language} />
            )}
            {presence === null ? <GooglePresenceAbsent retry={retry("presence")} /> : <GooglePresenceDetail section={presence} />}
          </BuyersSection>
        )}

        {/* Site Fixes: only what the scan found, as the first screen's list rows; the checks that could not run are one line under it. */}
        {fixes.line === null ? null : (
          <section id="holds" aria-labelledby="holds-h" className="card card-border bg-base-100 col-span-full min-w-0 overflow-hidden" data-testid="report-problems">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-4 py-3">
              <h2 id="holds-h" className="text-xl font-bold">
                {copy(unread ? "report.unread.found" : "problem.section.title")}
              </h2>
              <p className="text-base-content/70 text-sm">{fixes.line}</p>
            </div>
            <FixRows cards={fixes.cards} checks={fixes.checks} notRun={unread ? null : fixes.notRun} />
          </section>
        )}
        {/* The method, closed: one row per problem; a link into a step opens it. */}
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

        {/* The offer card at the close, `/pricing`'s own; the phone bar is the first screen's. None where nothing was measured. */}
        {unread ? null : (
          <div className="col-span-full">
            <PricingCard startAction={start} {...p.offer} firstPage={closed || report.freePage !== null} tiles={false} />
          </div>
        )}
      </main>
    </Surface>
  );
}
