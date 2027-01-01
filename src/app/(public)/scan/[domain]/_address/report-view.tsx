// BUILD §4.1 — the report, whole (SPEC §2 *User gets*, DESIGN *Report order*).
//
// The first screen sells (`_modules/first-screen.tsx`); below it, what we read the business as, the competitor table, the fixes, the
// method and the offer card at the close. At most one notice. Nothing here branches on payment, session or tier:
// one page is free and the rest are named for a customer, and nothing is blurred. A section the scan could not produce is a named absent
// section with one written line, never an empty card or a spinner.
import type React from "react";
import { CircleAlert } from "lucide-react";
import { Surface } from "@/ui/layout";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import type { ScoreFactorName } from "@/lib/measure/score";
import { COUNTRIES, isCountry, isLanguage, measuredLocale } from "@/lib/locale/locales";
import { countryOfDomain } from "@/lib/locale/read";
import { localeOfReport, type StoredReport } from "@/lib/scan/report";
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
import type { AddressNotice, WrittenPage } from "./state";
import { ReadAsBlock, type ReadAsChip } from "./verdict";
import { rescoredOf } from "./rescored";
import { startReportCheckout } from "./checkout";
import { kindAndIndustry, whereLine } from "./read-as";
import { readAsWords } from "./words";
import { writePageDate } from "@/lib/publish/render/byline";
import type { BusinessUnderstanding } from "@/lib/business/types";
import { profileOfReport, understandBusiness } from "@/lib/business/understanding";
import { BuyersSection, BuyersTable } from "../_modules/buyers";
import { BOT_PROTECTION, HOME_TIMEOUT } from "@/lib/measure/challenge";
// The category has one home — the market the profile inferred. `categoryOf` is the one derivation
// of it, and the screen reads it here.
import { categoryOf, marketStands, trainingOptOutOf } from "@/lib/scan/sections";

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

/** A total switch: at most one line, ever. Every line takes the warning tone. */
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
 * SPEC §2: a report measured in a town it would no longer be measured in says when it was read
 * and that the reading has changed since.
 */
function ReadsDifferentlyLine(p: { report: StoredReport; shown: boolean }): React.JSX.Element | null {
  if (!p.shown) return null;
  const readOn = writePageDate(new Date(p.report.rescoredAt ?? p.report.verdict.measuredAt), "UTC");
  return (
    <p className="col-span-full text-sm text-base-content/70" data-testid="report-reads-differently">
      {copy("turn.report.stale", { date: readOn })}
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
  if (guessed) {
    const listing = p.report.locale?.listingReads;
    const guess = copy("report.locale.guessed", where);
    return line(listing === undefined ? guess : `${guess} ${copy("report.locale.listing-reads", { country: named(listing, countries) })}`);
  }
  if (fellBack === undefined) return null;
  if (isCountry(fellBack.country)) {
    return line(
      copy("turn.report.country", {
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

function NoticeLine(p: { notice: AddressNotice }): React.JSX.Element {
  return (
    <div role="alert" className="alert alert-warning">
      <CircleAlert size={20} strokeWidth={1.75} aria-hidden />
      <span>{noticeOf(p.notice)}</span>
    </div>
  );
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
    readsDifferently?: boolean;
    writtenPage?: WrittenPage;
    hasLogo?: boolean;
    site?: boolean;
  };
  offer?: Pick<NonNullable<Parameters<typeof PricingCard>[0]>, "refused" | "taken">;
}): React.JSX.Element {
  const { report, notice } = p.state;
  const measuredOn = writePageDate(report.verdict.measuredAt, "UTC");
  const stands = marketStands(report);
  const rescored = rescoredOf(report);
  const cards = cardsOf(report, unblockLines(report.blockedAgents));
  const aiAnswers = stands ? report.aiAnswers : null;
  const presence = stands ? report.presence : null;
  const missingPages = missingPagesOf(report);
  const unread = nothingMeasured({ aiAnswers, presence }, missingPages);
  // A page we write is a row of the first screen's list, so it is not a fix here.
  const fixes = fixesOf(cards.filter((card) => card.fix.kind !== "we_write"), reportChecksOf(report));
  const profile = profileOfReport(report);
  const understanding =
    profile === null ? null : understandBusiness({ domain: report.domain, profile, locale: measuredLocale(report) });
  // Start buys from this report, so its scan is the checkout's origin and the site is provisioned on this domain.
  const start = startReportCheckout.bind(null, report.domain, report.scanId);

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
          overflow check. */}
      <main className="col-span-full grid grid-cols-subgrid gap-y-5">
        {/* Drawn only when there is a notice, so an empty row costs the fold nothing. */}
        {notice === null ? null : (
          <div className="col-span-full">
            <NoticeLine notice={notice} />
          </div>
        )}

        <FirstScreen
          report={report}
          shown={{ aiAnswers, presence }}
          date={measuredOn}
          measurement={stands ? (measurementLine(report) ?? copy("report.measurement")) : null}
          hasLogo={p.state.hasLogo === true}
          {...(rescored === null ? {} : { rescored: { on: writePageDate(rescored.at, "UTC"), before: rescored.before } })}
          missing={missingPages}
          freePage={report.freePage === null ? null : { ...report.freePage, beats: beatsOf(report) }}
          written={p.state.writtenPage}
          site={p.state.site === true}
          startAction={start}
          offer={p.offer}
          underTitle={<ReadsDifferentlyLine report={report} shown={p.state.readsDifferently === true && p.state.site !== true} />}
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

        {unread ? null : (
          <BuyersSection>
            <BuyersTable ai={aiAnswers} presence={presence} />
            {aiAnswers === null ? (
              <AiAnswersAbsent />
            ) : (
              <AiAnswersDetail section={aiAnswers} serps={report.serps} language={localeOfReport(report).language} />
            )}
            {presence === null ? <GooglePresenceAbsent /> : <GooglePresenceDetail section={presence} />}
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
            <PricingCard startAction={start} {...p.offer} firstPage tiles={false} />
          </div>
        )}
      </main>
    </Surface>
  );
}
