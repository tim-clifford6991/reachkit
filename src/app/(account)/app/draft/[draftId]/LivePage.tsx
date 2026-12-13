// SPEC §7 — a live page's two parts on its screen (board `PageDetail`, plates F4b/F8): *How It's Doing* — this week
// in Google, how far it has got on Google and in AI answers, what happens next — and the rail, with when it went
// live, Edit and Stop. After a Stop (R9) the controls leave and one line stays, with Put it back while a hosted
// page's window is open.
//
// Every value is the weekly pass's stored reading (`search_reading`); a step
// nothing has read says so and is never drawn as reached or as 0. On
// WordPress there are no server logs, so the steps only they can see are
// not drawn.
import type React from "react";
import Link from "next/link";
import { Check, ExternalLink, Pencil, RefreshCw, Sparkles, type LucideIcon } from "lucide-react";
import { fill } from "@/lib/presentation/copy/fill";
import { FIRST_PAGE_PLACES } from "@/lib/measure/page-reading";
import type { Label } from "@/lib/opportunities/verdicts/types";
import type { AnswerEngine } from "@/lib/opportunities/types";
import { PlaceLine } from "@/ui/charts/PlaceLine";
import { formatCount, formatDate, formatShortDay } from "../../_shell/format";
import { LabelBadge } from "../../_shell/verdict";
import { ENGINE_LABEL } from "../../_shell/page-target-words";
import { TakeDownControl } from "../../calendar/TakeDown";
import { putBackWords, stopWords } from "../../calendar/take-down-words";
import { useWritable } from "../../_shell/writable";
import type { DraftView, LiveFacts } from "./model";
import { SHAPE } from "./shape";
import type { DraftWords } from "./words";

const NEXT = {
  working: "draft.next.working",
  climbing: "draft.next.climbing",
  too_early: "draft.next.too_early",
  not_moving: "draft.next.not_moving",
} as const satisfies Record<Label, string>;

const PAUSE_HREF = "/app/settings/pages";
const LADDER = {
  google: { title: "draft.ladder.google", testId: "live-ladder-google", icon: Check, reached: "bg-success text-success-content" },
  ai: { title: "draft.ladder.ai", testId: "live-ladder-ai", icon: Sparkles, reached: "bg-primary text-primary-content" },
} as const satisfies Record<string, { title: string; testId: string; icon: LucideIcon; reached: string }>;
const STOP_NOTE_ID = "live-stop-note";
// A 44px target, as wide as the rail.
const EDIT = "btn btn-soft btn-primary min-h-11";
const WEEK_ID = "live-week";

/** One step of the ladder: reached on a date, not yet, or not measured. */
interface Step {
  key: "draft.ladder.live" | "draft.ladder.found" | "calendar.live.showing" | "draft.live.first-page" | "draft.ladder.read" | "draft.ladder.linked";
  at: string | null;
  detail: string | null;
}

function dateOf(iso: string | undefined, timeZone: string): string | null {
  return iso === undefined ? null : formatDate(new Date(iso), timeZone);
}

function placesWord(n: number, w: DraftWords): string {
  return n === 1 ? w["draft.live.places.one"] : fill(w["draft.live.places"], { n: formatCount(n) });
}

function engines(linkedBy: readonly string[] | null, w: DraftWords): string | null {
  const names = (linkedBy ?? []).flatMap((engine) => {
    const key = ENGINE_LABEL[engine as AnswerEngine];
    return key === undefined ? [] : [w[key]];
  });
  return names.length === 0 ? null : names.join(", ");
}

function googleSteps(live: LiveFacts, timeZone: string, w: DraftWords): Step[] {
  const { reading } = live;
  const reached = reading?.reached ?? {};
  const moved = reading?.first != null && reading.place !== null && reading.first.at !== reading.at;
  const steps: Step[] = [{ key: "draft.ladder.live", at: formatDate(live.since, timeZone), detail: null }];
  if (!live.wordpress) steps.push({ key: "draft.ladder.found", at: dateOf(reached.found, timeZone), detail: null });
  steps.push({
    key: "calendar.live.showing",
    at: dateOf(reached.showing, timeZone),
    detail: moved ? fill(w["draft.ladder.places"], { from: formatCount(reading.first!.place), to: formatCount(reading.place!.value) }) : null,
  });
  steps.push({ key: "draft.live.first-page", at: dateOf(reached.firstPage, timeZone), detail: null });
  return steps;
}

function aiSteps(live: LiveFacts, timeZone: string, w: DraftWords): Step[] {
  const reached = live.reading?.reached ?? {};
  const linked = dateOf(reached.linkedByAi, timeZone);
  const by = engines(live.reading?.linkedBy ?? null, w);
  const steps: Step[] = [];
  if (!live.wordpress) steps.push({ key: "draft.ladder.read", at: dateOf(reached.readByAi, timeZone), detail: null });
  steps.push({ key: "draft.ladder.linked", at: linked === null || by === null ? linked : `${linked} · ${by}`, detail: null });
  return steps;
}

function Ladder(p: { title: (typeof LADDER)[keyof typeof LADDER]["title"]; steps: readonly Step[]; measured: boolean; testId: string; icon: LucideIcon; reached: string; words: DraftWords }): React.JSX.Element {
  const Icon = p.icon;
  return (
    <div className="flex min-w-0 flex-col gap-2.5" data-testid={p.testId}>
      <h3 className="text-base font-semibold">{p.words[p.title]}</h3>
      {/* No rail: a reached step is a filled circle with its icon, a step not reached its number in a dashed ring. */}
      <ol className="flex min-w-0 flex-col gap-2.5 text-sm md:flex-row md:gap-1">
        {p.steps.map((step, at) => {
          const reached = step.at !== null;
          return (
            <li
              key={step.key}
              className="flex min-w-0 items-center gap-3 md:flex-1 md:flex-col md:gap-1.5 md:text-center"
              data-reached={reached ? "yes" : "not-yet"}
            >
              {reached ? (
                <span className={`grid size-7.5 shrink-0 place-items-center rounded-full ${p.reached}`} data-testid="live-step-icon">
                  <Icon size={16} strokeWidth={1.75} aria-hidden />
                </span>
              ) : (
                <span
                  className="border-base-content/40 text-base-content/70 grid size-7.5 shrink-0 place-items-center rounded-full border-[1.5px] border-dashed text-xs font-bold"
                  aria-hidden
                >
                  {at + 1}
                </span>
              )}
              <span className="min-w-0 font-semibold" data-testid="live-step-name">{p.words[step.key]}</span>
              <span className="ms-auto text-end text-xs text-base-content/70 md:ms-0 md:text-center" data-testid="live-step-at">
                {step.detail ?? step.at ?? p.words[p.measured ? "draft.ladder.not-yet" : "draft.ladder.unmeasured"]}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** The page's 28-day visits by source, and its clicks through while the switch is on and it has visits; never a 0 for unread. */
function visitsRows(live: LiveFacts, timeZone: string, w: DraftWords): string[] {
  const { visits } = live;
  if (visits === "wordpress") return [w["overview.tile.visits.wordpress"]];
  if (visits === null) return [w["draft.live.visits.unread"]];
  const counts = { n: formatCount(visits.n), a: formatCount(visits.bySource.google), b: formatCount(visits.bySource.ai), c: formatCount(visits.bySource.other) };
  const record =
    visits.since === null
      ? fill(w["draft.live.visits.record"], counts)
      : fill(w["draft.live.visits.record.since"], { ...counts, date: formatDate(new Date(`${visits.since}T12:00:00Z`), timeZone) });
  return visits.clicks === null || visits.n === 0 ? [record] : [record, fill(w["draft.live.clicks"], { c: formatCount(visits.clicks) })];
}

/** The week's figure: its place and how far it moved, or the furthest step
 *  reached while it is not in results yet. */
function ThisWeek(p: { live: LiveFacts; stopped: boolean; timeZone: string; words: DraftWords }): React.JSX.Element {
  const { live, timeZone } = p;
  const { reading } = live;
  const place = reading?.place ?? null;
  const first = reading?.first ?? null;
  const moved = place !== null && first !== null && first.at !== reading!.at;
  const since = moved ? formatDate(new Date(first.at), timeZone) : "";
  const gain = moved ? first.place - place.value : 0;
  const line = !moved
    ? null
    : gain < 0
      ? fill(p.words["draft.live.down"], { places: placesWord(-gain, p.words), date: since })
      : gain === 0
        ? fill(p.words["draft.live.same"], { date: since })
        : place.value > FIRST_PAGE_PLACES
          ? fill(p.words["draft.live.up.near"], { places: placesWord(gain, p.words), date: since, gap: placesWord(place.value - FIRST_PAGE_PLACES, p.words) })
          : fill(p.words["draft.live.up"], { places: placesWord(gain, p.words), date: since });
  const found = live.wordpress ? undefined : reading?.reached.found;
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-5" data-testid="live-week-figure">
      <div className="flex min-w-0 flex-1 basis-80 flex-col gap-1.5">
        <h2 id={WEEK_ID} className="eyebrow">
          {p.words["draft.live.week"]}
        </h2>
        {place === null ? (
          <p className="min-w-0 wrap-anywhere" data-testid="live-furthest">
            {fill(p.words["draft.live.furthest"], {
              step: p.words[found === undefined ? "draft.ladder.live" : "draft.ladder.found"],
              date: formatDate(found === undefined ? live.since : new Date(found), timeZone),
            })}
          </p>
        ) : (
          <>
            <p className="flex min-w-0 flex-wrap items-baseline gap-2.5">
              <span className="num text-4xl font-semibold">{formatCount(place.value)}</span>
              <span className="text-sm text-base-content/70">
                {fill(p.words["draft.live.place"], { search: place.query })}
              </span>
            </p>
            {line === null ? null : <p className="min-w-0 font-semibold wrap-anywhere" data-testid="live-moved">{line}</p>}
          </>
        )}
        {/* A stopped page is off the site, and its Stopped line already says so. */}
        {p.stopped
          ? null
          : visitsRows(live, timeZone, p.words).map((row) => (
              <p key={row} className="text-sm text-base-content/70" data-testid="live-visits">
                {row}
              </p>
            ))}
      </div>
      {moved ? (
        <div className="flex w-full max-w-xs min-w-0 flex-col gap-1" data-testid="live-chart">
          <PlaceLine
            label={p.words["draft.live.chart"]}
            firstPage={FIRST_PAGE_PLACES}
            readings={[
              { name: formatDate(new Date(first.at), timeZone), place: first.place },
              { name: formatDate(new Date(reading!.at), timeZone), place: place.value },
            ]}
          />
          <p className="text-xs text-base-content/70">{p.words["draft.live.band"]}</p>
        </div>
      ) : null}
    </div>
  );
}

/** *Edit this page* (R19): the editor on this version, or the version of
 *  this address already waiting. */
function EditControl(p: { edit: LiveFacts["edit"]; onEdit: () => void; words: DraftWords }): React.JSX.Element | null {
  if (p.edit === null) return null;
  const inner = (
    <>
      <Pencil size={14} strokeWidth={1.75} aria-hidden />
      {p.words["draft.action.edit"]}
    </>
  );
  return p.edit.kind === "version" ? (
    <Link href={`/app/draft/${p.edit.draftId}`} className={EDIT} data-testid="live-edit">
      {inner}
    </Link>
  ) : (
    <button type="button" className={EDIT} data-testid="live-edit" onClick={p.onEdit}>
      {inner}
    </button>
  );
}

/** What happens next: a not-moving page names its planned update where the plan holds one. */
function nextStep(live: LiveFacts, timeZone: string, w: DraftWords): string {
  if (live.label === null) return w["draft.next.unmeasured"];
  if (live.planned === null) return w[NEXT[live.label]];
  return fill(w["draft.next.not_moving.planned"], { day: formatShortDay(new Date(`${live.planned.on}T12:00:00Z`), timeZone), reason: live.planned.reason ?? "" }).trim();
}

/** *How It's Doing*: the week's figure, the two ladders and what happens next. */
export function HowItsDoing(p: { live: LiveFacts; stopped: boolean; timeZone: string; words: DraftWords }): React.JSX.Element {
  const { live, timeZone } = p;
  return (
    <section className="flex min-w-0 flex-col gap-5" aria-labelledby={WEEK_ID} data-testid="live-week">
      {live.label === null ? null : <LabelBadge label={live.label} className="w-fit" words={p.words} />}
      <ThisWeek live={live} stopped={p.stopped} timeZone={timeZone} words={p.words} />
      <Ladder {...LADDER.google} steps={googleSteps(live, timeZone, p.words)} measured={live.reading !== null} words={p.words} />
      <div className="border-base-300 border-t pt-4">
        <Ladder {...LADDER.ai} steps={aiSteps(live, timeZone, p.words)} measured={live.reading !== null} words={p.words} />
      </div>
      {p.stopped ? null : (
        <p className="rounded-box bg-base-200 flex min-w-0 items-start gap-2.5 p-3 text-sm" data-testid="live-next">
          <RefreshCw size={16} strokeWidth={1.75} className="text-primary mt-0.5 shrink-0" aria-hidden />
          <span className="min-w-0 wrap-anywhere">
            <strong>{p.words["draft.next.title"]}</strong> {nextStep(live, timeZone, p.words)}
          </span>
        </p>
      )}
    </section>
  );
}

/** The page's own address, which opens it; a stopped page has none. */
export function LiveAddress(p: { url: string; words: DraftWords }): React.JSX.Element {
  return (
    <a href={p.url} target="_blank" rel="noopener" className="link link-primary link-hover min-w-0 font-mono text-sm break-all" data-testid="live-address">
      {p.url}
      <ExternalLink size={14} strokeWidth={1.75} className="ms-1 inline align-baseline" aria-hidden />
      <span className="sr-only"> {p.words["draft.live.new-tab"]}</span>
    </a>
  );
}

/** The live page's rail: since when, Edit and Stop with Stop's line, or the stopped page's line and Put it back. */
export function LiveRail(p: { view: DraftView; live: LiveFacts; onEdit: () => void; words: DraftWords }): React.JSX.Element {
  const { view, live } = p;
  const standing = view.takeDown;
  const writable = useWritable();
  return (
    <aside className={SHAPE.rail} aria-label={p.words["draft.decide.title"]} data-testid="live-rail">
      <div className="card-body min-w-0 gap-4 p-5">
        {standing?.kind === "stopped" ? (
          <div className="flex min-w-0 flex-col items-start gap-3 text-sm" data-testid="live-stopped-state">
            <p>{p.words["draft.stopped.line"]}</p>
            {standing.wordpress ? <p data-testid="live-stopped-wordpress">{p.words["draft.stopped.wordpress"]}</p> : null}
            {standing.putBackUntil === null ? null : (
              <>
                <p data-testid="live-put-back-until">
                  {fill(p.words["draft.put-back.until"], { date: formatDate(standing.putBackUntil, view.timeZone) })}
                </p>
                <TakeDownControl draftId={view.draftId} mode="put_back" words={putBackWords(p.words)} />
              </>
            )}
          </div>
        ) : (
          <>
            <p className="text-lg font-bold" data-testid="live-since">
              {fill(p.words["draft.live.since"], { date: formatShortDay(live.since, view.timeZone).split(" ").slice(1).join(" ") })}
            </p>
            <div className={SHAPE.foot} role="group" aria-label={p.words["draft.decide.title"]} data-testid="live-controls">
              {writable ? (
                <div className="grid grid-cols-1 gap-2 max-lg:auto-cols-fr max-lg:grid-flow-col max-lg:grid-cols-none">
                  <EditControl edit={live.edit} onEdit={p.onEdit} words={p.words} />
                  <TakeDownControl draftId={view.draftId} mode="stop" words={stopWords(p.words)} describedBy={STOP_NOTE_ID} />
                </div>
              ) : null}
              <p id={STOP_NOTE_ID} className="text-xs text-base-content/70 max-md:order-first" data-testid="live-stop-note">
                {p.words["draft.live.stop-note"]} {p.words["draft.live.pause-lead"]}
                {/* Underlined because it sits in a sentence: colour alone does not mark a link (WCAG 1.4.1, axe link-in-text-block). */}
                <Link href={PAUSE_HREF} className="link link-primary ms-1 decoration-1 underline-offset-2">
                  {p.words["draft.live.pause-link"]}
                </Link>
              </p>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
