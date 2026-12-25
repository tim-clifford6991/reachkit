// The eight jobs in four chapters, drawn by How it works in full and by the landing in short, so the two never differ.
import type React from "react";
import Link from "next/link";
import { ArrowRight, Building2, Calendar, Check, FileText, MessageSquare, RefreshCw, Search, ShieldCheck, Users, type LucideIcon } from "lucide-react";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { HOW_FACTS as F } from "./facts";
import { AskedToAi, BeforeLive, FactFile, MondayLabels, PageWithSources, SearchList, WeekPlan, WhoGetsThem } from "./visuals";

export const SLOTS = { ...F, hours: F.windowHours };

interface JobShape {
  /** The anchor on How it works that links reach it by. */
  readonly id: string;
  readonly icon: LucideIcon;
  /** How many lines it holds, `job.{name}.1` on. */
  readonly lines: number;
  /** How many of them the landing keeps: at most two, none that the job's picture or chapter already says. */
  readonly short: number;
  readonly Picture: () => React.JSX.Element;
}

/** The eight jobs in page order. */
export const JOBS = {
  know: { id: "research", icon: Building2, lines: 3, short: 1, Picture: FactFile },
  competitors: { id: "competitors", icon: Users, lines: 3, short: 2, Picture: WhoGetsThem },
  searches: { id: "questions", icon: Search, lines: 4, short: 2, Picture: SearchList },
  ai: { id: "ai", icon: MessageSquare, lines: 4, short: 2, Picture: AskedToAi },
  plan: { id: "plan", icon: Calendar, lines: 2, short: 1, Picture: WeekPlan },
  true: { id: "true", icon: ShieldCheck, lines: 4, short: 2, Picture: PageWithSources },
  live: { id: "pages", icon: FileText, lines: 4, short: 2, Picture: BeforeLive },
  current: { id: "current", icon: RefreshCw, lines: 3, short: 1, Picture: MondayLabels },
} as const satisfies Record<string, JobShape>;

export type JobName = keyof typeof JOBS;

/** `pictures` are the ones the landing draws. */
export const CHAPTERS = [
  { n: 1, jobs: ["know"], pictures: ["know"], line: "chapter.1.line" },
  { n: 2, jobs: ["competitors", "searches", "ai"], pictures: ["competitors", "ai"], line: null },
  { n: 3, jobs: ["plan", "true", "live"], pictures: ["true", "live"], line: "chapter.3.line" },
  { n: 4, jobs: ["current"], pictures: ["current"], line: null },
] as const satisfies readonly { n: number; jobs: readonly JobName[]; pictures: readonly JobName[]; line: CopyKey | null }[];

export const jobLines = (name: JobName): string[] => Array.from({ length: JOBS[name].lines }, (_, i) => copy(`job.${name}.${i + 1}` as CopyKey, SLOTS));

/** The lines the landing keeps of a job. */
export const shortLines = (name: JobName): string[] => jobLines(name).slice(0, JOBS[name].short);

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

/** A job beside its picture: the buyer's question, our answer, then any note the page adds. */
export function Job(p: { name: JobName; headingId?: string; children?: React.ReactNode }): React.JSX.Element {
  const { icon: Icon, Picture } = JOBS[p.name];
  return (
    <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-2">
      <div className="flex min-w-0 flex-col items-start gap-4">
        <span className="bg-primary text-primary-content grid size-10 shrink-0 place-items-center rounded-full">
          <Icon size={20} strokeWidth={1.75} aria-hidden />
        </span>
        <h3 id={p.headingId} className="text-2xl font-bold lg:text-3xl">
          {copy(`job.${p.name}.q`)}
        </h3>
        <Points lines={jobLines(p.name)} className="text-lg" />
        {p.children}
      </div>
      <div className="min-w-0">
        <Picture />
      </div>
    </div>
  );
}
