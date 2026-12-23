// How it works' pictures: each one draws Harbor Plumbing from `specimen.ts` in
// daisyUI parts. No sentence lives here; ReachKit's words are in the copy registry.
// `data-example` marks what is Harbor's, so no reader takes it for a fact about ReachKit. ReachKit's own words stay
// outside it: a marked line counts as an example on every page of the site.
import type React from "react";
import { Fragment } from "react";
import {
  ArrowDown,
  ArrowRight,
  Ban,
  Calendar,
  CircleStop,
  CircleX,
  Clock,
  Eye,
  FileText,
  Globe,
  Link,
  Pencil,
  PencilLine,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { FLOAT } from "@/ui/lift";
import { Num } from "../scan/[domain]/_address/measured";
import { HOW_FACTS } from "./facts";
import { EXAMPLES, LIVE_AT, weekDays, type Example } from "./specimen";

export const ICON = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;
export const CARD = "card card-border bg-base-100 min-w-0";
const SMALL = "text-base-content/70 text-xs";
const LABEL = "text-primary text-xs font-semibold";
const WELL = "rounded-box bg-base-200 flex min-w-0 flex-col gap-1 p-3";
const SMALL_ICON = { size: 12, strokeWidth: 1.75, "aria-hidden": true } as const;
/** A score's ring as the free report draws it, sized by the caller with `[--size:…]`. */
export const RING_TRACK = "radial-progress after:hidden shadow-[inset_0_0_0_5px_var(--color-base-200)] [--thickness:5px]";
export const SCORE_RING = `${RING_TRACK} text-primary`;
/** The icon tile a figure opens with. */
const ICON_TILE = "rounded-field grid size-9 flex-none place-items-center bg-base-200";

const E = EXAMPLES.plumber;
/** The day a planned page goes live, the first on Tuesday. */
const planDay = (i: number): string => weekDays()[i + 1]!;

/** The card every example sits in: what it shows, then what it says under itself. */
function Card(p: { title: React.ReactNode; foot?: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <figure className={`${CARD} ${FLOAT}`}>
      <div className="card-body gap-3 p-5 lg:p-6">
        <p className={LABEL}>{p.title}</p>
        {p.children}
        {p.foot === undefined ? null : <p className="text-base-content/70 text-sm">{p.foot}</p>}
      </div>
    </figure>
  );
}

const Rows = (p: { children: React.ReactNode }): React.JSX.Element => <ul className="divide-base-300 flex flex-col divide-y">{p.children}</ul>;

/** One line of a card; its badge goes under it below `sm`, so a long search keeps its own line. */
function Row(p: { name: React.ReactNode; line: React.ReactNode; end: React.ReactNode }): React.JSX.Element {
  return (
    <li className="flex min-w-0 flex-col items-start gap-1.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
      <span className="flex min-w-0 flex-col gap-0.5" data-example>
        <span className="font-semibold">{p.name}</span>
        <span className="text-base-content/70 text-sm">{p.line}</span>
      </span>
      {p.end}
    </li>
  );
}

const Tag = (p: { tone: string; children: React.ReactNode }): React.JSX.Element => (
  <span className={`badge badge-soft h-auto shrink-0 py-0.5 ${p.tone}`}>{p.children}</span>
);

const From = (p: { path: string }): React.JSX.Element => (
  <span className="text-primary flex min-w-0 items-start gap-1 font-mono text-xs break-all">
    <Link {...SMALL_ICON} className="mt-0.5 shrink-0" />
    {copy("how.read.from", { source: `${E.site}${p.path}` })}
  </span>
);

const FACTS = ["sell", "work", "apart", "expect"] as const;

/** `#research`: the fact file, each fact with the page it came from. */
export function FactFile(): React.JSX.Element {
  return (
    <Card title={copy("how.read.title")}>
      <dl className="divide-base-300 flex flex-col divide-y">
        {FACTS.map((fact) => (
          <div key={fact} className="flex min-w-0 flex-col gap-0.5 py-2.5">
            <dt className={SMALL}>{copy(`how.read.${fact}`)}</dt>
            <dd className="flex min-w-0 flex-col gap-0.5" data-example>
              <span className="font-semibold">{E.read[fact].text}</span>
              <From path={E.read[fact].path} />
            </dd>
          </div>
        ))}
      </dl>
      <p className="rounded-box border-primary text-primary flex items-center gap-2 border border-dashed px-3 py-2 text-sm font-semibold">
        <Pencil {...ICON} className="shrink-0" />
        {copy("how.read.add")}
      </p>
    </Card>
  );
}

/** `#competitors`: who Google and AI send the buyers to today. */
export function WhoGetsThem(): React.JSX.Element {
  return (
    <Card title={<span data-example>{copy("how.rivals.who", { buyers: E.buyers })}</span>} foot={copy("how.rivals.who.foot")}>
      <Rows>
        {E.rivals.map((rival) => (
          <Row
            key={rival.name}
            name={rival.name}
            line={rival.ai ? copy("how.rivals.who.ai", { search: E.question }) : copy("how.rivals.who.google", { search: E.search })}
            end={rival.ai ? <Tag tone="badge-error">{copy("how.rivals.who.ahead")}</Tag> : <Tag tone="badge-warning">{copy("how.rivals.google")}</Tag>}
          />
        ))}
      </Rows>
    </Card>
  );
}

const REASON_TONE = {
  "how.reason.rival": "badge-error",
  "how.reason.fits": "badge-success",
  "how.reason.gap": "badge-primary",
  "how.reason.off": "",
} as const;

/** `#questions`: the searches kept and the one dropped. */
export function SearchList(): React.JSX.Element {
  return (
    <Card title={<span data-example>{copy("how.pick.list", { buyers: E.buyers })}</span>} foot={copy("job.searches.more.1")}>
      <Rows>
        {E.searches.map((q) => {
          const search = <Num phrase>{q.search}</Num>;
          return (
            <Row
              key={q.search}
              name={q.reason === "how.reason.off" ? <s className="inline-block">{search}</s> : search}
              line={copy("how.pick.volume", { n: q.volume.toLocaleString("en-US") })}
              end={<Tag tone={REASON_TONE[q.reason]}>{copy(q.reason)}</Tag>}
            />
          );
        })}
      </Rows>
    </Card>
  );
}

/** `#ai`: one question asked to AI, and the answer that leaves the business out. */
export function AskedToAi(): React.JSX.Element {
  return (
    <Card title={copy("how.rivals.one")}>
      <p className="rounded-box bg-primary text-primary-content self-end px-4 py-2" data-example>{E.question}</p>
      <div className="rounded-box bg-base-200 flex flex-col gap-1.5 p-4">
        <p className={`${LABEL} flex items-center gap-1`}>
          <Sparkles {...SMALL_ICON} />
          {copy("how.rivals.answer")}
        </p>
        <p data-example>{E.answer}</p>
      </div>
      <p className="rounded-box border-error text-error flex items-start gap-2 border border-dashed px-3 py-2 text-sm font-semibold">
        <CircleX {...ICON} className="mt-0.5 shrink-0" />
        <span className="flex flex-col" data-example>
          <span>{copy("how.rivals.absent", { business: E.business })}</span>
          <span>{copy("how.rivals.next")}</span>
        </span>
      </p>
    </Card>
  );
}

/** `#plan`: the week's pages, each with why it was chosen. */
export function WeekPlan(): React.JSX.Element {
  return (
    <Card title={<span data-example>{copy("how.week.name", { business: E.business })}</span>} foot={copy("job.plan.more.1", HOW_FACTS)}>
      <Rows>
        {E.plan.map((page, i) => (
          <Row
            key={page.title}
            name={page.title}
            line={copy("how.mail.why", { why: page.why })}
            end={<span className="num text-base-content/70 shrink-0 text-xs">{planDay(i).split(" ")[0]}</span>}
          />
        ))}
      </Rows>
    </Card>
  );
}

/** `#true`: a page with where each fact came from. */
export function PageWithSources(): React.JSX.Element {
  return (
    <Card title={<span className="font-mono break-all">{E.blog}</span>}>
      <p className="text-xl font-bold" data-example>{E.page.title}</p>
      {E.page.facts.map((fact) => (
        <p key={fact.text} className="flex min-w-0 flex-col gap-1" data-example>
          <span className="bg-primary/10 rounded px-1">{fact.text}</span>
          <From path={fact.path} />
        </p>
      ))}
      <p className="flex flex-col gap-1 text-sm">
        <s className="text-base-content/70" data-example>{E.page.never}</s>
        <span className="text-error flex items-center gap-1 text-xs font-semibold">
          <Ban {...SMALL_ICON} className="shrink-0" />
          {copy("how.true.never")}
        </span>
      </p>
      <span className="badge badge-success gap-1 self-start">
        <ShieldCheck size={14} strokeWidth={1.75} aria-hidden />
        {copy("how.true.passed")}
      </span>
    </Card>
  );
}

const EditOrStop = (): React.JSX.Element => (
  <>
    <span className="badge badge-ghost badge-sm gap-1">
      <Pencil {...SMALL_ICON} />
      {copy("how.week.edit")}
    </span>
    <span className="badge badge-ghost badge-sm gap-1">
      <CircleStop {...SMALL_ICON} />
      {copy("how.week.stop")}
    </span>
  </>
);

/** `#pages`: a written page waiting in the account. */
export function BeforeLive(): React.JSX.Element {
  return (
    <Card title={copy("how.live.title")} foot={copy("job.live.3")}>
      <p className="text-lg font-semibold" data-example>{E.page.title}</p>
      <p className="flex items-center gap-2 text-sm" data-example>
        <Clock {...ICON} className="shrink-0" />
        {copy("how.week.waiting", { time: LIVE_AT })}
      </p>
      <p className="text-base-content/70 font-mono text-sm break-all">{E.blog}</p>
      <div className="flex flex-wrap items-center gap-2">
        <EditOrStop />
        <span className="text-sm font-semibold">{copy("how.live.nothing")}</span>
      </div>
    </Card>
  );
}

const LABELS = [
  ["working", "badge-success"],
  ["climbing", "badge-primary"],
  ["too_early", ""],
  ["not_moving", "badge-warning"],
] as const;

/** `#current`: live pages, each with its Monday label. */
export function MondayLabels(): React.JSX.Element {
  return (
    <Card title={copy("how.current.title")}>
      <Rows>
        {LABELS.map(([label, tone]) => (
          <Row key={label} name={E.live[label]} line={copy(`how.current.${label}`, HOW_FACTS)} end={<Tag tone={tone}>{copy(`pages.label.${label}`)}</Tag>} />
        ))}
      </Rows>
      <p className="rounded-box bg-success/10 text-success flex items-center gap-2 px-3 py-2 text-sm font-semibold">
        <RefreshCw {...ICON} className="shrink-0" />
        {copy("how.current.foot")}
      </p>
    </Card>
  );
}

const ROAD = [
  [1, PencilLine],
  [2, ShieldCheck],
  [3, Eye],
  [4, Globe],
] as const satisfies readonly (readonly [number, LucideIcon])[];

/** The road every page takes; down a phone, across from `lg`. */
export function Road(): React.JSX.Element {
  return (
    <div className="flex flex-col gap-8">
      <ol className="flex flex-col gap-6 lg:flex-row lg:items-start">
        {ROAD.map(([n, Icon]) => (
          <Fragment key={n}>
            {n > 1 ? (
              <li aria-hidden className="text-base-content/30 hidden self-center lg:block">
                <ArrowRight size={24} strokeWidth={1.75} />
              </li>
            ) : null}
            <li className="flex min-w-0 flex-1 flex-col items-center gap-2 text-center">
              <span className={`grid size-14 place-items-center rounded-full ${n === ROAD.length ? "bg-success/10 text-success" : "bg-primary/10 text-primary"}`}>
                <Icon size={24} strokeWidth={1.75} aria-hidden />
              </span>
              <span className="font-bold">{copy(`landing.road.${n}`)}</span>
              <span className="text-base-content/70 text-sm">{copy(`landing.road.${n}.line`, HOW_FACTS)}</span>
            </li>
          </Fragment>
        ))}
      </ol>
      <p className="rounded-box border-error text-error mx-auto flex max-w-xl items-center gap-2 border border-dashed px-5 py-3 font-semibold">
        <CircleX {...ICON} className="shrink-0" />
        {copy("landing.road.foot")}
      </p>
    </div>
  );
}

const WHEN = [
  ["first", Calendar],
  ["found", Search],
  ["showing", Eye],
  ["top", TrendingUp],
] as const;

/** One step of a timeline: when, what happens then, and its own icon, so no step borrows the tick of "Live". */
export interface WhenStep {
  readonly at: string;
  readonly what: string;
  readonly icon: LucideIcon;
}

export const WHEN_STEPS = (): readonly WhenStep[] =>
  WHEN.map(([step, icon]) => ({
    at: copy(`how.when.${step}.at` as CopyKey),
    what: copy(`how.when.${step}.what` as CopyKey),
    icon,
  }));

/** `#found`: what moves when, as time ranges and never as dates. */
export function WhatToExpect(): React.JSX.Element {
  const steps = WHEN_STEPS();
  return (
    <div className={CARD}>
      <div className="card-body gap-3">
        <h3 className="text-base font-semibold">{copy("how.when.title")}</h3>
        <ul className="timeline timeline-vertical timeline-compact min-w-0">
          {steps.map((step, i) => (
            <li key={step.at}>
              {i > 0 ? <hr className="bg-base-300" /> : null}
              <div className="timeline-middle text-primary">
                <step.icon {...ICON} />
              </div>
              <div className="timeline-end mb-3 flex min-w-0 flex-col">
                <span className="text-sm font-semibold">{step.at}</span>
                <span className="text-base-content/70 text-sm">{step.what}</span>
              </div>
              {i < steps.length - 1 ? <hr className="bg-base-300" /> : null}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** `#you-do`: three steps once, then nothing every week. */
export function YourPart(): React.JSX.Element {
  const last = E.plan.length - 1;
  return (
    <figure className={CARD}>
      <div className="card-body gap-4">
        <ol className="steps steps-vertical min-w-0">
          <li className="step step-primary">
            <span className="flex min-w-0 flex-col items-start text-start">
              <span className="font-semibold">{copy("how.part.one")}</span>
              <span className={SMALL}>{copy("how.part.one.line")}</span>
            </span>
          </li>
          <li className="step step-primary">
            <span className="flex min-w-0 flex-col items-start text-start">
              <span className="flex flex-wrap items-center gap-1 font-semibold">
                <span className="badge badge-ghost badge-sm">{copy("how.part.optional")}</span>
                {copy("how.part.two")}
              </span>
              <span className={SMALL}>{copy("how.part.two.line")}</span>
            </span>
          </li>
          <li className="step step-primary">
            <span className="flex min-w-0 flex-col items-start text-start">
              <span className="font-semibold">{copy("how.part.three")}</span>
              <span className={SMALL}>{copy("how.part.three.line")}</span>
              <span className="flex flex-wrap gap-1">
                <span className="badge badge-ghost badge-sm gap-1">
                  <Link {...SMALL_ICON} />
                  {copy("how.part.pill.line")}
                </span>
              </span>
            </span>
          </li>
        </ol>
        <p className="flex items-center gap-1 text-sm font-semibold">
          <ArrowDown {...ICON} />
          {copy("how.part.after")}
        </p>
        <div className={WELL}>
          <span className="flex flex-wrap items-center gap-2">
            <span className="num text-base-content/70 text-xs" data-example>{`${planDay(last)} · ${LIVE_AT}`}</span>
            <span className="badge badge-soft badge-success badge-sm">{copy("how.part.page")}</span>
          </span>
          <span className="text-sm font-semibold" data-example>{E.plan[last]!.title}</span>
          <span className="flex flex-wrap gap-1">
            <EditOrStop />
          </span>
          <span className={SMALL}>{copy("how.part.window")}</span>
        </div>
      </div>
    </figure>
  );
}

/** The three figures a free report opens on: the score in its ring, and an icon tile on each other figure. */
export function ReportGlance(e: Example): React.JSX.Element {
  return (
    <figure className={CARD} aria-label={copy("how.start.glance")}>
      <div className="card-body gap-3">
        <p className={LABEL}>{copy("how.start.glance")}</p>
        <div className="stats stats-vertical min-w-0">
          {/* Spans, so the score, its band and its name read as one line. */}
          <div className="stat px-0">
            <span
              aria-hidden
              className={`stat-figure ${SCORE_RING} [--size:4rem]`}
              style={{ "--value": e.report.score } as React.CSSProperties}
            />
            <span className="stat-value text-3xl" data-example>{copy("how.start.score", { score: e.report.score, max: 100 })}</span>
            <span className="stat-title text-base-content font-semibold">{copy("band.score.hard-to-find")}</span>
            <span className="stat-desc text-base-content/70 whitespace-normal">{copy("how.start.score.name")}</span>
          </div>
          <div className="stat px-0">
            <span aria-hidden className={`stat-figure ${ICON_TILE}`}>
              <Sparkles {...ICON} />
            </span>
            <div className="stat-desc text-base-content text-sm whitespace-normal" data-example>
              {copy("how.start.ai", { n: e.report.mentioned, total: e.report.asked })}
            </div>
            <progress aria-hidden className="progress progress-primary mt-2" value={e.report.mentioned} max={e.report.asked} />
          </div>
          <div className="stat px-0">
            <span aria-hidden className={`stat-figure ${ICON_TILE}`}>
              <FileText {...ICON} />
            </span>
            <div className="stat-desc text-base-content text-sm whitespace-normal" data-example>
              {copy("how.start.missing", { n: e.report.missing })}
            </div>
          </div>
        </div>
        <figcaption className={SMALL} data-example>{copy("how.start.caption", { business: e.business })}</figcaption>
      </div>
    </figure>
  );
}

