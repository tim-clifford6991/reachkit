// The eight jobs in four chapters, drawn by How it works in full and by the landing in short, so the two never differ.
import type React from "react";
import Link from "next/link";
import { ArrowRight, Building2, Calendar, Check, FileText, MessageSquare, RefreshCw, Search, ShieldCheck, Users, type LucideIcon } from "lucide-react";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { HOW_FACTS as F } from "./facts";
import { AskedToAi, BeforeLive, CARD, FactFile, MondayLabels, PageWithSources, SearchList, WeekPlan, WhoGetsThem } from "./visuals";

const BODY = "text-base-content/70";
export const SLOTS = { ...F, hours: F.windowHours };

interface JobShape {
  /** The anchor on How it works that links reach it by. */
  readonly id: string;
  readonly icon: LucideIcon;
  /** How many lines its detail holds. */
  readonly more: number;
  readonly Picture: () => React.JSX.Element;
}

/** The eight jobs in page order. */
export const JOBS = {
  know: { id: "research", icon: Building2, more: 4, Picture: FactFile },
  competitors: { id: "competitors", icon: Users, more: 2, Picture: WhoGetsThem },
  searches: { id: "questions", icon: Search, more: 2, Picture: SearchList },
  ai: { id: "ai", icon: MessageSquare, more: 2, Picture: AskedToAi },
  plan: { id: "plan", icon: Calendar, more: 3, Picture: WeekPlan },
  true: { id: "true", icon: ShieldCheck, more: 4, Picture: PageWithSources },
  live: { id: "pages", icon: FileText, more: 4, Picture: BeforeLive },
  current: { id: "current", icon: RefreshCw, more: 3, Picture: MondayLabels },
} as const satisfies Record<string, JobShape>;

export type JobName = keyof typeof JOBS;
export const JOB_NAMES = Object.keys(JOBS) as JobName[];

export const CHAPTERS = [
  { n: 1, jobs: ["know"] },
  { n: 2, jobs: ["competitors", "searches", "ai"] },
  { n: 3, jobs: ["plan", "true", "live"] },
  { n: 4, jobs: ["current"] },
] as const satisfies readonly { n: number; jobs: readonly JobName[] }[];

/** `job.{name}.{prefix}1` to `{count}`. */
export const jobLines = (name: JobName, prefix: string, count: number): string[] =>
  Array.from({ length: count }, (_, i) => copy(`job.${name}.${prefix}${i + 1}` as CopyKey, SLOTS));

export const Points = (p: { lines: readonly string[]; className?: string }): React.JSX.Element => (
  <ul className="flex flex-col gap-2.5">
    {p.lines.map((line) => (
      <li key={line} className={`flex items-start gap-2.5 ${p.className ?? ""}`}>
        <Check size={18} strokeWidth={1.75} aria-hidden className="text-success mt-1 shrink-0" />
        <span className="min-w-0">{line}</span>
      </li>
    ))}
  </ul>
);

/** The way to How it works, or to one job's own section there; `py-3` on a 20px line makes it a 44px target. */
export function See(p: { name?: JobName }): React.JSX.Element {
  return (
    <Link href={p.name === undefined ? "/how-it-works" : `/how-it-works#${JOBS[p.name].id}`} prefetch={false} className="link link-hover link-primary inline-flex items-center gap-1 py-3 text-sm font-semibold">
      {copy(p.name === undefined ? "landing.work.link" : `job.${p.name}.link`)}
      <ArrowRight size={14} strokeWidth={1.75} aria-hidden />
    </Link>
  );
}

/** A job beside its picture: the buyer's question, what we do, then whatever the page adds. */
export function Job(p: { name: JobName; headingId?: string; children: React.ReactNode }): React.JSX.Element {
  const { icon: Icon, Picture } = JOBS[p.name];
  return (
    <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-2">
      <div className="flex min-w-0 flex-col items-start gap-4">
        <p className="flex items-center gap-2.5">
          <span className="bg-primary text-primary-content grid size-10 shrink-0 place-items-center rounded-full">
            <Icon size={20} strokeWidth={1.75} aria-hidden />
          </span>
          <span className={`${BODY} font-semibold italic`}>{copy(`job.${p.name}.q`)}</span>
        </p>
        <h3 id={p.headingId} className="text-2xl font-bold lg:text-3xl">
          {copy(`job.${p.name}.title`)}
        </h3>
        <Points lines={jobLines(p.name, "", 3)} className="text-lg" />
        {p.children}
      </div>
      <div className="min-w-0">
        <Picture />
      </div>
    </div>
  );
}

const NUMBERS = [
  ["how.numbers.pages", F.pages],
  ["how.numbers.searches", F.searches],
  ["how.numbers.answers", F.answers],
  ["how.numbers.checks", F.checks],
  ["how.numbers.week", F.weekPages],
] as const satisfies readonly (readonly [CopyKey, number])[];

export function Numbers(): React.JSX.Element {
  return (
    <ul className="grid grid-cols-2 gap-3 md:grid-cols-5">
      {NUMBERS.map(([key, figure], i) => (
        <li key={key} className={`${CARD} items-center gap-1 p-5 text-center ${i === NUMBERS.length - 1 ? "col-span-2 md:col-span-1" : ""}`}>
          <span className={`${BODY} text-sm`}>{copy("how.numbers.upto")}</span>
          <span className="text-primary text-5xl font-extrabold tracking-tight">{figure}</span>
          <span className={`${BODY} text-sm`}>{copy(key)}</span>
        </li>
      ))}
    </ul>
  );
}
