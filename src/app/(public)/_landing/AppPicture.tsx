// The hero's right column: the example business's Overview in a browser frame, as the app draws it (side panel, head,
// the next page, the four tiles, This Week), from the app's own keys, tiles and badges, so it cannot say what the app does not.
// The tiles draw no trend line: the chart library would take `/` over its script budget.
// `inert`: nothing inside is focusable or announced; the landing wraps the figure in one link to the live demo, named by the caption.
import type React from "react";
import { ArrowRight, ChevronRight, Clock, Clock4, CircleStop, Eye, RefreshCw } from "lucide-react";
import { WEEK_PLAN } from "@/lib/config/constants";
import { copy } from "@/lib/presentation/copy";
import { FLOAT } from "@/ui/lift";
import { SiteMark } from "@/ui/SiteMark";
import { BrandMark } from "@/app/_brand/Brand";
import { TileBody } from "@/app/(account)/app/_overview/TileBody";
import { DESTINATIONS, DESTINATION_COPY_KEY, DESTINATION_ICON } from "@/app/(account)/app/_shell/destinations";
import { formatDay, SHELL_LOCALE } from "@/app/(account)/app/_shell/format";
import { KindChip, StateBadge } from "@/app/(account)/app/calendar/DayCard";
import { dayWords } from "@/app/(account)/app/calendar/words";
import { EXAMPLES, EXAMPLE_TILES, LIVE_AT, drawnDay, weekDays, type PlannedDay } from "../_how/specimen";

/** Bound to names: the copy sweep reads a bare JSX string as voice. */
const APP_HOST = "app.reachkit.app";
const TEST_ID = "landing-app";
const ZONE = "UTC";
const STATE = { live: "live", waiting: "written", planned: "planned" } as const satisfies Record<PlannedDay["state"], string>;

/** Today is the drawn week's Tuesday: its page waits to go live, and the rest of the week follows. */
const TODAY = 1;
/** Week 3: 12 live with 1 this week leaves 11 before it, two weeks at 7 a week. */
const WEEK_N = 3;

export function AppPicture(): React.JSX.Element {
  const { plan, business, site } = EXAMPLES.software;
  const days = weekDays();
  const words = dayWords();
  const live = plan.filter((day) => day.state === "live").length;
  const title = copy("overview.week.pages", { n: String(plan.length) });
  const dates = { due: drawnDay(7), goLive: null, timeZone: ZONE };
  const next = new Intl.DateTimeFormat(SHELL_LOCALE, { timeZone: ZONE, day: "numeric", month: "short" }).format(drawnDay(7));
  return (
    <figure className="mx-auto flex w-full max-w-xl min-w-0 flex-col gap-3 lg:max-w-none" data-testid={TEST_ID}>
      <div className={`mockup-browser border-base-300 bg-base-100 w-full border ${FLOAT}`}>
        <div className="mockup-browser-toolbar">
          <div className="input min-w-0">{APP_HOST}</div>
        </div>
        {/* From `sm` the app at about a desktop's width shows at 60%; below it the phone layout draws at full size, so its text stays readable. */}
        <div inert className="border-base-300 flex min-w-0 border-t text-left sm:[zoom:0.6]">
          <div className="border-base-300 hidden w-60 shrink-0 content-start gap-5 border-e p-4 xl:grid">
            <p className="flex min-w-0 items-center gap-2 ps-3 text-lg font-extrabold tracking-tight">
              <BrandMark />
              {copy("chrome.wordmark")}
            </p>
            <p className="flex min-w-0 items-center gap-2 px-3 text-sm">
              <SiteMark domain={site} hasLogo={false} size={20} />
              <span className="num text-base-content/70 truncate">{site}</span>
            </p>
            <ul className="menu w-full gap-1 p-0">
              {DESTINATIONS.map((destination) => {
                const Icon = DESTINATION_ICON[destination];
                return (
                  <li key={destination}>
                    <span className={`min-h-11 content-center items-center ${destination === "overview" ? "bg-primary/10 text-primary font-semibold" : ""}`}>
                      <Icon size={20} strokeWidth={1.75} aria-hidden />
                      {copy(DESTINATION_COPY_KEY[destination])}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-4 p-4 sm:p-6">
            <div className="flex min-w-0 flex-col gap-1.5">
              <p className="eyebrow">{copy("overview.head.eyebrow", { n: String(WEEK_N), day: formatDay(drawnDay(TODAY), ZONE) })}</p>
              <p className="min-w-0 text-3xl font-bold tracking-tight">{copy("overview.head.title")}</p>
            </div>
            <div className="card card-border bg-base-100 min-w-0">
              <div className="card-body min-w-0 flex-row flex-wrap items-center gap-x-5 gap-y-3.5 p-4 sm:p-5">
                <span className="rounded-field bg-primary/10 text-primary grid size-9 shrink-0 place-items-center">
                  <Clock4 className="size-5" strokeWidth={1.75} aria-hidden />
                </span>
                <div className="flex min-w-0 flex-[1_1_20rem] flex-col gap-0.5">
                  <p className="text-primary text-xs font-bold tracking-[0.1em] uppercase">{copy("overview.today.eyebrow", { time: LIVE_AT })}</p>
                  {plan[TODAY]!.kind === "update" ? <div className="flex"><KindChip update words={words} /></div> : null}
                  <p className="line-clamp-2 min-w-0 font-bold">{plan[TODAY]!.title}</p>
                </div>
                <div className="flex min-w-0 flex-wrap items-start gap-2.5">
                  <span className="btn btn-soft btn-primary min-h-11">
                    <Eye size={20} strokeWidth={1.75} aria-hidden />
                    {copy("overview.alert.pending-veto.action")}
                  </span>
                  <span className="btn btn-ghost btn-warning min-h-11">
                    <CircleStop size={20} strokeWidth={1.75} aria-hidden />
                    {copy("overview.waiting.stop")}
                  </span>
                </div>
              </div>
            </div>
            <ul className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-4">
              {EXAMPLE_TILES.map((tile) => (
                <li key={tile.key} className="card card-border bg-base-100 flex min-w-0">
                  <TileBody tile={tile} dates={dates} />
                </li>
              ))}
            </ul>
            <div className="card card-border bg-base-100 min-w-0">
              <div className="card-body min-w-0 flex-row items-center gap-3 p-4 sm:hidden">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-base font-bold">{title}</span>
                  <span className="num text-base-content/70 text-sm">{copy("overview.week.summary", { live: String(live), left: String(plan.length - live) })}</span>
                </span>
                <ChevronRight aria-hidden className="text-base-content/70 size-5 shrink-0" />
              </div>
              <div className="card-body hidden min-w-0 gap-3.5 p-6 sm:flex">
                <div className="flex min-w-0 items-center justify-between gap-4">
                  <span className="text-xl font-bold tracking-tight">{title}</span>
                  <span className="text-primary text-sm font-semibold">{copy("overview.week.calendar-link")}</span>
                </div>
                <ol className="grid min-w-0 auto-cols-fr grid-flow-col gap-2.5">
                  {plan.map((day, i) => (
                    <li key={day.title} className={`card min-w-0 items-start gap-1.5 px-2 py-3 ${i === TODAY ? "bg-primary/10 ring-primary ring-1" : "bg-base-200"}`}>
                      <span className="num text-base-content/70 text-xs whitespace-nowrap">{days[i]}</span>
                      <KindChip update={day.kind === "update"} words={words} />
                      <span className="min-w-0 text-sm leading-snug font-semibold wrap-anywhere">{day.title}</span>
                      <span className="mt-auto flex min-w-0">
                        {day.state === "waiting" ? (
                          <span className="badge badge-sm badge-soft badge-primary shrink-0 gap-1 font-semibold whitespace-nowrap">
                            <Clock aria-hidden className="size-3" />
                            {LIVE_AT}
                          </span>
                        ) : (
                          <StateBadge state={STATE[day.state]} words={words} />
                        )}
                      </span>
                    </li>
                  ))}
                </ol>
                <p className="text-base-content/70 flex min-w-0 items-center gap-2 text-sm">
                  <RefreshCw size={16} strokeWidth={1.75} aria-hidden className="shrink-0" />
                  {copy("overview.week.next", { date: next, n: String(WEEK_PLAN.days) })}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
      <figcaption className="text-base-content/70 flex flex-col items-center gap-1 text-center text-sm">
        {copy("landing.inside.caption", { business })}
        <span className="link link-primary inline-flex items-center gap-1 font-semibold">
          {copy("landing.inside.demo")}
          <ArrowRight size={14} strokeWidth={1.75} aria-hidden />
        </span>
      </figcaption>
    </figure>
  );
}
