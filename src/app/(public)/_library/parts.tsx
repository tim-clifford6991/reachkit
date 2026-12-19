// Issue 1458 — the frame every library page shares: the about page's
// reading column, the closing block, and the sources line. daisyUI
// classes in place, no wrapper of a daisyUI part.
import type React from "react";
import Link from "next/link";
import {
  ArrowRight,
  ChartColumn,
  Check,
  Compass,
  Database,
  List,
  PenLine,
  Sparkles,
  User,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Surface } from "@/ui/layout";
import { SITE_PROFILE, WORDPRESS_CONNECT } from "@/lib/config/constants";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { parseDomain } from "@/lib/scan/domain";
import { ScanForm } from "../_landing/ScanForm";
import { scanFormWords } from "../_landing/scan-form-words";
import { HOW_FACTS } from "../_how/facts";
import { Head } from "./head";
import { type ComparisonGroup } from ".";

/** Attribute values, never sentences (the copy sweep). */
export const CARD = "card bg-base-100 shadow-(--shadow-card)";
export const BODY = "card-body gap-3";
export const LIST = "list-disc ps-6";
/** A white band the full width of the viewport behind a section, over the tinted ground, as the boards alternate them. */
export const BAND = "bg-base-100 py-10 shadow-[0_0_0_100vmax_var(--color-base-100)] [clip-path:inset(0_-100vmax)]";
/** The heading ink: near-black over the column's softer body text. */
const HEADINGS = "[&_:is(h1,h2,h3)]:text-base-content";

/** Each kind of tool's icon, wherever the board names the kind. */
export const GROUP_ICON: Record<ComparisonGroup, LucideIcon> = {
  ai: PenLine,
  suite: Database,
  checker: List,
  competitors: Users,
  audience: Compass,
  data: ChartColumn,
};

const TILE_TONE = {
  primary: "bg-primary/10 text-primary",
  muted: "bg-base-200 text-base-content/70",
  solid: "bg-primary text-primary-content",
  success: "bg-success/10 text-success",
  warning: "bg-warning/10 text-warning",
  plain: "bg-base-100 text-primary",
} as const;

/** A tinted square holding one icon, as the boards draw beside a heading or a row. */
export function Tile(p: { Icon: LucideIcon; tone?: keyof typeof TILE_TONE }): React.JSX.Element {
  return (
    <span aria-hidden className={`rounded-field grid size-9 flex-none place-items-center ${TILE_TONE[p.tone ?? "primary"]}`}>
      <p.Icon size={18} strokeWidth={1.75} />
    </span>
  );
}

/** When to pick which: a tile and a title, then check bullets; ReachKit's card carries the primary edge. */
export function Pick(p: { title: React.ReactNode; items: readonly string[]; Icon: LucideIcon; ours?: boolean }): React.JSX.Element {
  return (
    <div className={`${CARD} ${p.ours ? "border-primary border-[1.5px]" : ""}`}>
      <div className={BODY}>
        <div className="flex min-w-0 items-center gap-3">
          <Tile Icon={p.Icon} tone={p.ours ? "solid" : "muted"} />
          {p.title}
        </div>
        <ul className="flex flex-col gap-2">
          {p.items.map((item) => (
            <li key={item} className="flex items-start gap-2.5">
              <Check size={16} strokeWidth={2} aria-hidden className={`mt-1 shrink-0 ${p.ours ? "text-primary" : "text-base-content/70"}`} />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
/** The section holding a page's scan field. */
export const START_ID = "start";

/** The reading column: an article's own text, narrower than the asks between its parts. */
export const READ = "mx-auto flex w-full min-w-0 max-w-(--w-read) flex-col gap-4";

/** The page: the one head, then the column under it. */
export function LibraryPage(p: {
  testId: string;
  /** Where the page sits, above the heading. */
  trail?: React.ReactNode;
  title: string;
  mark?: string;
  lead?: React.ReactNode;
  aside?: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <Surface
      arms={{
        compact: { kind: "declared", note: "one reading column with its own 16px gutter, as the v36 boards draw it" },
        medium: { kind: "same-as-below" },
        wide: { kind: "same-as-below" },
      }}
    >
      <main className={`text-base-content/80 ${HEADINGS} mx-auto flex w-full min-w-0 max-w-5xl flex-col gap-12 px-4 py-12 leading-relaxed`} data-testid={p.testId}>
        <Head top={p.trail} title={p.title} mark={p.mark} lead={p.lead} aside={p.aside} />
        <article className="mx-auto flex w-full min-w-0 flex-col gap-4">{p.children}</article>
      </main>
    </Surface>
  );
}

/** Where a page sits, drawn in place of the eyebrow: the index it belongs to as a 44px link, then its place in it. */
export function Trail(p: { label: string; href: string; index: string; here?: string }): React.JSX.Element {
  return (
    <nav aria-label={p.label} className="breadcrumbs text-base-content/70 py-0 text-sm">
      <ul>
        <li>
          <Link href={p.href} className="link link-primary link-hover inline-flex min-h-11 items-center font-semibold">
            {p.index}
          </Link>
        </li>
        {p.here === undefined ? null : <li>{p.here}</li>}
      </ul>
    </nav>
  );
}

type Row = readonly [CopyKey, CopyKey];

/** The two-column section above the loop: what this page gives, beside what ReachKit gives your site. */
interface Weekly {
  readonly title: CopyKey;
  readonly lead?: CopyKey;
  readonly them: CopyKey;
  readonly us: CopyKey;
  readonly rows: readonly Row[];
}

/** Compare's head card: what a tool leaves you beside what ReachKit does. */
export function CompareCard(): React.JSX.Element {
  const w = wordsOf({
    title: "library.close.compare.title",
    them: "library.close.compare.them",
    us: "library.close.compare.us",
    rows: ([1, 2, 3, 4, 5] as const).map((n): Row => [`library.close.compare.${n}.them`, `library.close.compare.${n}.us`]),
  });
  return <WeeklyCard w={w} titled />;
}

/** Every figure a closing sentence states, read from the constants that run the product. */
export const FIGURES = {
  weekPages: HOW_FACTS.weekPages,
  checks: HOW_FACTS.checks,
  windowHours: HOW_FACTS.windowHours,
  searches: HOW_FACTS.searches,
  pages: SITE_PROFILE.MAX_PAGES,
};
/** The call under a page's opening: down to the scan field at the foot. */
export function ScanJump(): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <Link href={`#${START_ID}`} className="btn btn-primary btn-soft">
        {copy("landing.start.cta")}
        <ArrowRight size={16} strokeWidth={1.75} aria-hidden />
      </Link>
      <p className="text-base-content/70 font-mono text-xs">{copy("landing.hero.assurance")}</p>
    </div>
  );
}

/** The weekly section's words, resolved. */
export interface WeeklyWords {
  readonly title: string;
  readonly lead?: string;
  readonly them: string;
  readonly us: string;
  readonly rows: readonly (readonly [string, string])[];
}

/** A compare row's side, opening with its icon. */
function Side(p: { text: string; className: string; Icon: LucideIcon }): React.JSX.Element {
  return (
    <span className={`${p.className} flex min-w-0 items-start gap-2`}>
      <p.Icon size={16} strokeWidth={1.75} aria-hidden className="mt-1 flex-none" />
      <span className="min-w-0">{p.text}</span>
    </span>
  );
}

/** The them-and-us rows in one card; titled where it stands alone as a head's card. */
function WeeklyCard(p: { w: WeeklyWords; titled?: true }): React.JSX.Element {
  const w = p.w;
  return (
    <div className={CARD}>
      <div className={BODY}>
        {p.titled ? <h2 className="card-title">{w.title}</h2> : null}
        <div aria-hidden className="text-base-content/70 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-3 text-xs font-semibold tracking-wide uppercase">
          <span>{w.them}</span>
          <ArrowRight size={14} strokeWidth={1.75} className="mt-0.5" />
          <span className="text-primary">{w.us}</span>
        </div>
        <ul className="divide-base-300 flex min-w-0 flex-col divide-y">
          {w.rows.map(([them, us]) => (
            <li key={them} className="grid min-w-0 grid-cols-1 gap-1 py-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:gap-3">
              <Side text={them} className="text-base-content/70" Icon={User} />
              <ArrowRight size={16} strokeWidth={1.75} aria-hidden className="text-primary hidden sm:block" />
              <Side text={us} className="font-semibold" Icon={Sparkles} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** What this page gives beside what ReachKit gives, and anything the page sets under it, on a white band. */
export function WeeklyLoop(p: { w: WeeklyWords; children?: React.ReactNode }): React.JSX.Element {
  const w = p.w;
  return (
    <section className={`flex min-w-0 flex-col gap-4 ${BAND}`}>
      <div className="flex min-w-0 flex-col gap-2">
        <h2 className="break-words">{w.title}</h2>
        {w.lead === undefined ? null : <p>{w.lead}</p>}
      </div>
      <WeeklyCard w={w} />
      {p.children}
    </section>
  );
}

function wordsOf(w: Weekly): WeeklyWords {
  return {
    title: copy(w.title),
    ...(w.lead === undefined ? {} : { lead: copy(w.lead, FIGURES) }),
    them: copy(w.them),
    us: copy(w.us),
    rows: w.rows.map(([them, us]) => [copy(them, FIGURES), copy(us, FIGURES)] as const),
  };
}

/** The site a tool was just asked about, as the scan field would read it. */
export function checkedDomain(value: string): string | undefined {
  const parsed = parseDomain(value);
  return parsed.ok ? parsed.domain : undefined;
}

const TEARDOWN_ROW_1: Row = ["library.close.teardown.1.them", "library.close.teardown.1.us"];
const TEARDOWN_ROW_3: Row = ["library.close.teardown.3.them", "library.close.teardown.3.us"];
const TOOL = { title: "library.close.tools.title", them: "library.close.tool.them", us: "library.close.weekly" } as const;
const TEARDOWN = { them: "library.close.teardown.them", us: "library.close.teardown.us" } as const;

/** Each page's rows: what it leaves you beside what ReachKit does. */
const COMPARES = {
  tools: {
    ...TOOL,
    them: "library.close.tools.them",
    rows: [
      ["library.close.tools.1.them", "library.close.tools.1.us"],
      ["library.close.tools.2.them", "library.close.tools.2.us"],
      ["library.close.tools.3.them", "library.close.tools.3.us"],
    ],
  },
  meta: {
    ...TOOL,
    rows: [
      ["library.close.tool.1.them", "library.close.meta.1.us"],
      ["library.close.meta.2.them", WORDPRESS_CONNECT ? "library.close.tool.wordpress" : "library.close.tools.2.us"],
      ["library.close.meta.3.them", "library.close.meta.3.us"],
    ],
  },
  onpage: {
    ...TOOL,
    rows: [
      ["library.close.tool.1.them", "library.close.onpage.1.us"],
      ["library.close.onpage.2.them", WORDPRESS_CONNECT ? "library.close.tool.wordpress" : "library.close.tools.2.us"],
      ["library.close.onpage.3.them", "library.close.onpage.3.us"],
    ],
  },
  scans: {
    title: "library.close.scans.title",
    lead: "library.close.scans.lead",
    them: "library.close.scans.them",
    us: "library.close.weekly",
    rows: [
      ["library.close.scans.1.them", "library.close.scans.1.us"],
      ["library.close.scans.2.them", "library.close.scans.2.us"],
      ["library.close.scans.3.them", "library.close.scans.3.us"],
    ],
  },
  teardowns: {
    ...TEARDOWN,
    title: "library.close.teardowns.title",
    rows: [TEARDOWN_ROW_1, ["library.close.teardowns.2.them", "library.close.teardown.2.us"], TEARDOWN_ROW_3],
  },
  teardown: {
    ...TEARDOWN,
    title: "library.close.teardown.title",
    rows: [TEARDOWN_ROW_1, ["library.close.teardown.2.them", "library.close.teardown.2.us"], TEARDOWN_ROW_3],
  },
} as const satisfies Record<string, Weekly>;

/** A page's compare rows under their heading, on a white band. */
export function Compare(p: { variant: keyof typeof COMPARES }): React.JSX.Element {
  return <WeeklyLoop w={wordsOf(COMPARES[p.variant])} />;
}

/** About's close: the scan field in a tinted band. */
export function LearnClose(): React.JSX.Element {
  return (
    <section id={START_ID} aria-labelledby="start-h" className="rounded-box border-primary/20 bg-primary/10 mt-6 flex scroll-mt-20 flex-col items-center gap-3.5 border px-5 py-8 text-center sm:px-10 sm:py-12">
      <h2 id="start-h">{copy("landing.close.heading")}</h2>
      <div className="w-full max-w-xl text-start">
        <ScanForm words={scanFormWords(copy("landing.start.cta"))} />
      </div>
      <p className="text-base-content/70 text-sm">{copy("landing.hero.assurance")}</p>
    </section>
  );
}

/** Every page that names another company's product says whose name it is. */
export function Trademarks(): React.JSX.Element {
  return <p className="text-base-content/70 text-sm">{copy("library.trademarks")}</p>;
}

/** Back to the index the page belongs to. */
export function BackLink(p: { href: string; label: CopyKey }): React.JSX.Element {
  return (
    <p>
      <Link href={p.href} className="link link-primary">
        {copy(p.label)}
      </Link>
    </p>
  );
}
