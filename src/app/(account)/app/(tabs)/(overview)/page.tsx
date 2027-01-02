// SPEC §4 *Overview, top to bottom* — `/app`, in order: the head, today's page
// (or the line or card in its place), what we read of the business until it is answered, a changed fact's card, the four tiles and what they count, this
// week's pages, and the one optional line about the customer's own site.
//
// **Every read is a stored one.** No module fetches for itself, so the render
// performs no measurement, no vendor call and no model call.
//
// **It declares no `Surface`:** the shell's layout owns this route's screen
// root (see `../layout.tsx`).
import type React from "react";
import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Wrench } from "lucide-react";
import { readNextDueOn, readPublishNext, readWeeks, readZone } from "../../_shell/provider";
import { readFacts, readOverview } from "../../_overview/provider";
import { readTiles } from "../../_overview/tiles-provider";
import { Tiles } from "../../_overview/Tiles";
import { firstPassOf, overviewNotice, readOnboarding, readReleaseNotice, readStepsEnded } from "../../_shell/onboarding";
import { FirstPageNotice, ReleaseNoticeLine } from "../../_shell/OnboardingStatus";
import { MARKET_TOO_SMALL, readSavedChange } from "../../_shell/remeasure";
import { Failed, Part } from "../../_shell/Part";
import { partWords } from "../../_shell/words";
import { formatDate, formatDay, formatShortDay, formatTime } from "@/lib/presentation/format";
import { copy } from "@/lib/presentation/copy";
import { dayKeyOf } from "../../calendar/dates";
import { readBlog } from "../../issues/provider";
import { ISSUES_HREF } from "../../_overview/alerts";
import { OverviewHead } from "../../_overview/OverviewHead";
import { BusinessCheck } from "../../_overview/BusinessCheck";
import { readBusinessCheck } from "../../_overview/business-check";
import { FactsCard } from "../../_overview/FactsCard";
import { WaitingPageCard } from "../../_overview/WaitingPageCard";
import { WeekWaiting } from "../../_overview/WeekWaiting";
import { HEAD, OVERVIEW, REGION } from "../../_overview/frame";
import { TilesSkeleton } from "../../_overview/skeletons";
import { requireSetUpAccount } from "../../_session/account";
import { spare } from "../../_session/demo";
import { nameStands, nameToConfirm } from "@/lib/account/billing";
import { ConfirmName } from "../../../_site/ConfirmName";
import { SiteProgress } from "../../../_site/SiteProgress";
import { HomeLive, HomeStep } from "../../../_site/HomeStep";
import { homeStands } from "@/lib/site-start/going-live";

export const metadata: Metadata = { title: copy("meta.app.overview.title") };

/** Where publishing is turned back on. */
const PUBLISHING_SETTINGS = "/app/settings/pages";

/** "Mon 16 Nov": a site-local day, as This Week dates its checks. */
const shortDay = (day: string): string => formatShortDay(new Date(`${day}T12:00:00Z`), "UTC");

export default async function OverviewPage(): Promise<React.JSX.Element> {
  // Every read starts here, together; one an arm below does not draw is dropped, and a value one needs is a promise.
  const publishingRead = readPublishNext();
  const onboardingRead = readOnboarding();
  // Plan's own week and day cards, reached at the call: Plan's modules reach the
  // market's, and this screen's graph holds no vendor client. Where it cannot be
  // read its slot says so and the rest stands.
  const thisWeekRead = import("../../_overview/this-week")
    .then(async (m) => ({ week: await m.readThisWeek(), ThisWeek: m.ThisWeek }))
    .catch(spare(null));
  const noticeRead = readReleaseNotice();
  const factsRead = readFacts();
  const tilesRead = readTiles();
  const businessRead = readBusinessCheck();
  for (const read of [noticeRead, factsRead, tilesRead]) read.catch(() => null);
  const [timeZone, weeks, nextDueOn, publishing, overview, onboarding, stepsEnded, blog] = await Promise.all([readZone(), readWeeks(), readNextDueOn(), publishingRead, readOverview(), onboardingRead, readStepsEnded(), readBlog()]);
  const business = await businessRead;
  const businessCheck = business === null ? null : <BusinessCheck check={business} page={overview.waitingPage} />;
  const steps = <FirstPageNotice state={onboarding} ended={stepsEnded} />;
  // Until the address is connected no page can go live: the screen is the
  // connect arm alone, and no part of it names a go-live time or a total.
  if (overview.connect !== null) {
    const { ConnectAddress } = await import("../../_overview/ConnectAddress");
    return (
      <div className={OVERVIEW} data-testid="overview">
        {/* An address broken now comes first; one not connected yet waits under the steps. */}
        {overview.connect.broken ? null : steps}
        <ConnectAddress
          connect={overview.connect}
          page={overview.waitingPage}
          timeZone={timeZone}
          today={overview.today}
        >
          {businessCheck}
        </ConnectAddress>
        {overview.connect.broken ? steps : null}
      </div>
    );
  }

  // Until its homepage is live the screen says how far it is, and asks for what only the customer can give.
  const { userId, siteId, homepage } = await requireSetUpAccount();
  const toConfirm = homepage === undefined ? null : await nameToConfirm(userId).catch(spare(null));
  const home = homepage === undefined ? null : await homeStands(siteId);
  const confirmName = toConfirm === null ? null : <ConfirmName ask={toConfirm} live={home?.at === "live"} />;
  if (home !== null && home.at !== "live") {
    return (
      <div className={OVERVIEW} data-testid="overview">
        {confirmName}
        {home.at === "unnamed" ? <SiteProgress stand={await nameStands(userId)} /> : <HomeStep stand={home} />}
        {overview.waitingPage === null ? null : <WaitingPageCard page={overview.waitingPage} timeZone={timeZone} now={overview.today} />}
      </div>
    );
  }

  // Only the first pass plans the week: a later re-check leaves the one there is.
  const first = firstPassOf(onboarding);
  const running = first !== null && first.waiting !== true;
  const thisWeek = running ? null : await thisWeekRead;
  const notice =
    onboarding.kind === "none" || onboarding.kind === "ended"
      ? overviewNotice({ onboarding, notice: await noticeRead, weekZero: weeks.kind === "none" })
      : null;
  // The side panel's choice is the one request; the supply line below asks only where the panel is collapsed and the choice is not on screen.
  const panelAsks = onboarding.kind === "notice" && onboarding.key === MARKET_TOO_SMALL;
  const asks = panelAsks || notice === MARKET_TOO_SMALL || (toConfirm !== null && toConfirm.email !== null);

  const facts = await factsRead;
  const week = thisWeek?.week ?? null;
  const weekPages = week?.pages ?? 0;

  // The head. A page that cannot go out without the customer outranks "nothing needs you"; while a notice asks for something the day alone is the heading.
  const today = formatDay(overview.today, timeZone);
  const eyebrow = weeks.kind === "counted" ? copy("overview.head.eyebrow", { n: String(weeks.week), day: today }) : today;
  const needs = overview.needsYou;
  // The lead names no Google figure: the tiles below are the one place for them. Before the first Monday check it names that check.
  const n = String(weekPages);
  const one = weekPages === 1;
  const lead =
    week === null || weekPages === 0
      ? null
      : week.checked === null
        ? week.nextCheck === null
          ? null
          : one || week.chosen === null
            ? copy("overview.head.lead.first-check", { date: shortDay(week.nextCheck) })
            : copy("overview.head.lead.week1", { n, date: shortDay(week.chosen), next: shortDay(week.nextCheck) })
        : week.chosen === null
          ? copy("overview.head.lead.last-check", { date: shortDay(week.checked) })
          : week.chosen === week.today
            ? copy(one ? "overview.head.lead.chosen.one" : "overview.head.lead.chosen", { n })
            : [
                copy(one ? "overview.head.lead.chosen-on.one" : "overview.head.lead.chosen-on", { n, date: shortDay(week.chosen) }),
                ...(week.chosen === week.checked ? [] : [copy("overview.head.lead.checked", { date: shortDay(week.checked) })]),
              ].join(" ");
  const firstLive = week?.checked === null ? ((await tilesRead)?.firstLive ?? null) : null;

  // The week's supply line: under an empty week, or as today's line when supply left today empty.
  // A first check that did not finish is why nothing is planned, never the market; the panel that says it is not drawn on a phone or when collapsed.
  const unfinished = onboarding.kind === "notice" && onboarding.key === "setup.release.incomplete" ? copy(onboarding.key, { due: formatDate(nextDueOn, timeZone) }) : null;
  const supplyLine = unfinished ?? (overview.supply.kind === "said" ? copy(overview.supply.key) : null);
  // In place of the today card: paused, or one quiet line about today.
  const paused = publishing.next === null && publishing.because === "publishing_paused";
  const { lastLive } = overview;
  const quiet = lastLive !== null && dayKeyOf(lastLive, timeZone) === dayKeyOf(overview.today, timeZone)
    ? copy("overview.today.live", { time: formatTime(lastLive, timeZone) })
    : week?.skippedToday === true && weekPages > 0
      ? supplyLine
      : null;

  // The customer's own site: every check worth fixing, and the missing blog link.
  const fixes = overview.siteIssues + (blog === null ? 0 : 1);
  const supply = weekPages === 0 ? supplyLine : null;
  // An unread week or supply count is never "every page is planned".
  const weekUnread = unfinished === null && (week === null || (weekPages === 0 && overview.supply.kind === "unread"));

  return (
    <div className={OVERVIEW} data-testid="overview">
      {confirmName}
      {/* News until its first page is live as well, and never beside a name that is switched off. */}
      {home === null || overview.lastLive !== null || toConfirm?.at === "offline" ? null : <HomeLive siteId={siteId} host={home.name} writing={first !== null} timeZone={timeZone} now={overview.today} />}
      <div className={HEAD}>
        {steps}
        <ReleaseNoticeLine noticeKey={notice} saved={notice === MARKET_TOO_SMALL ? await readSavedChange().catch(spare(null)) : null} due={formatDate(nextDueOn, timeZone)} />
        <OverviewHead
          eyebrow={needs === null && asks ? null : eyebrow}
          title={needs !== null ? copy("overview.alert.needs-you", { title: needs.title }) : asks ? eyebrow : copy("overview.head.title")}
          action={needs === null ? null : { label: copy(needs.actionKey), href: needs.href }}
          lead={lead}
        />
        {firstLive === null ? null : (
          <p className="min-w-0 text-sm text-base-content/70" data-testid="overview-first-live">
            {copy("overview.head.first-live", { date: formatShortDay(firstLive, timeZone) })}
          </p>
        )}
      </div>

      {paused ? (
        <section className="card card-border min-w-0 bg-base-100" data-testid="overview-paused">
          <div className="card-body min-w-0 gap-3 p-4 sm:p-5 md:flex-row md:items-center md:justify-between">
            <p className="min-w-0">{copy("next-publish.paused")}</p>
            <Link className="btn btn-soft btn-sm min-h-11 shrink-0" href={PUBLISHING_SETTINGS}>
              {copy("overview.paused.action")}
            </Link>
          </div>
        </section>
      ) : overview.waitingPage !== null ? (
        <WaitingPageCard
          page={overview.waitingPage}
          timeZone={timeZone}
          now={overview.today}
        />
      ) : quiet === null ? null : (
        <p className="min-w-0 text-sm text-base-content/70" data-testid="overview-today-line">
          {quiet}
        </p>
      )}

      {businessCheck}

      {facts === null ? null : <FactsCard {...facts} held={publishing.next === null} />}

      <Part testId="overview-tiles-failed" words={partWords()}>
        <Suspense fallback={<TilesSkeleton />}>
          <TilesRow read={tilesRead} dates={{ due: nextDueOn, goLive: publishing.next, timeZone: timeZone }} />
        </Suspense>
      </Part>

      {running ? (
        <div className="min-w-0" data-frame={REGION.week}>
          <WeekWaiting />
        </div>
      ) : thisWeek !== null && week !== null && weekPages > 0 ? (
        <div className="min-w-0" data-frame={REGION.week}>
          <thisWeek.ThisWeek week={week} />
        </div>
      ) : weekUnread ? (
        <Failed testId="overview-week-failed" words={partWords()} />
      ) : supply === null ? null : (
        <p className={`min-w-0 text-sm text-base-content/70 ${panelAsks ? "hidden lg:in-[:checked~*]:block" : ""}`} data-testid="overview-supply">
          {supply}
        </p>
      )}

      {fixes === 0 ? null : (
        <Link className="card card-border min-w-0 bg-base-100 hover:border-primary" href={ISSUES_HREF} data-testid="overview-fixes">
          <span className="card-body min-w-0 flex-row flex-wrap items-center gap-x-3.5 gap-y-2.5 px-5 py-3.5 text-sm">
            <span className="grid size-8 shrink-0 place-items-center rounded-field bg-base-200 text-base-content/70" aria-hidden>
              <Wrench className="size-5" strokeWidth={1.75} />
            </span>
            <span className="min-w-0 flex-[1_1_18rem]">
              <strong>{fixes === 1 ? copy("overview.fixes.line.one") : copy("overview.fixes.line", { n: String(fixes) })}</strong>
              <span className="text-base-content/70">{` ${copy("overview.fixes.optional")}`}</span>
            </span>
            <span className="font-semibold text-primary">{copy("overview.fixes.see")}</span>
          </span>
        </Link>
      )}
    </div>
  );
}

/** The tiles stream in when their rows land; rows that could not be read say so in the row's place, never zeros. */
async function TilesRow(p: { read: ReturnType<typeof readTiles>; dates: React.ComponentProps<typeof Tiles>["dates"] }): Promise<React.JSX.Element> {
  const tiles = await p.read;
  if (tiles === null) throw new Error("overview: tiles unreadable");
  return <Tiles model={tiles} dates={p.dates} />;
}
