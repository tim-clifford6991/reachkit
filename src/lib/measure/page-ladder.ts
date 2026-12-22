// SPEC §4 (owner E4, 2026-10-19; board Main) — how far the live pages have
// got: each step's count over the stored readings, and one row per page with
// its highest steps and its label. Pure; a step nothing read is `null`, never 0.
import type { Reached, PageReading } from "@/lib/measure/page-reading";
import type { CopyKey } from "@/lib/presentation/copy";
import type { Label } from "@/lib/opportunities/verdicts/types";
import { verdict } from "@/lib/opportunities/verdicts/verdict";
import type { PublishedPage } from "./published";

type StepKey = keyof Reached | "live";

interface StepDef {
  step: StepKey;
  name: CopyKey;
}

const GOOGLE: readonly StepDef[] = [
  { step: "live", name: "draft.ladder.live" },
  { step: "found", name: "draft.ladder.found" },
  { step: "showing", name: "draft.ladder.showing" },
  { step: "firstPage", name: "draft.ladder.first-page" },
];

const AI: readonly StepDef[] = [
  { step: "readByAi", name: "draft.ladder.read" },
  { step: "linkedByAi", name: "draft.ladder.linked" },
  { step: "aiVisit", name: "draft.ladder.visit" },
];

export interface StepFigure {
  /** Its place on its own ladder, from 1. */
  n: number;
  name: CopyKey;
  /** Pages that reached it; `null` where no page it can be read on was read. */
  count: number | null;
  /** The pages it can be read on that have a reading; "live" counts every live page. */
  of: number;
  /** Every live page it can be read on, read or not: Overview's one "of N". */
  on: number;
}

export interface LadderRow {
  id: string;
  title: string;
  /** The page's own screen; `null` where the publish kept no draft. */
  href: string | null;
  label: Label | null;
  /** Its highest Google step, and its highest AI step; `null` when none. */
  google: CopyKey;
  ai: CopyKey | null;
  measured: boolean;
  /** Each step the page can be read on, in order, and whether it got there. */
  dots: { google: StepDot[]; ai: StepDot[] };
}

export interface StepDot {
  name: CopyKey;
  reached: boolean;
}

export interface PageLadder {
  live: number;
  /** Live pages with no reading yet, so a step's `of` can sit below `live`. */
  unread: number;
  google: StepFigure[];
  ai: StepFigure[];
  climbing: number;
  /** Visits from Google search this week, counted on the live pages; `null` where none can be counted. */
  visits: number | null;
  /** Before any page shows in results: how many pages are live. */
  week1: { live: number } | null;
  rows: LadderRow[];
}

function reached(page: PublishedPage, step: StepKey): boolean {
  return step === "live" || page.reading?.reached[step] !== undefined;
}

function figures(defs: readonly StepDef[], pages: readonly PublishedPage[]): StepFigure[] {
  return defs.flatMap((def, i): StepFigure[] => {
    if (pages.length === 0) return [];
    const read = def.step === "live" ? pages : pages.filter((page) => page.reading != null);
    const count = read.length === 0 ? null : read.filter((page) => reached(page, def.step)).length;
    return [{ n: i + 1, name: def.name, count, of: read.length, on: pages.length }];
  });
}

function highest(defs: readonly StepDef[], page: PublishedPage): CopyKey | null {
  return defs.filter((def) => reached(page, def.step)).at(-1)?.name ?? null;
}

function dotsOf(defs: readonly StepDef[], page: PublishedPage): StepDot[] {
  return defs.map((def) => ({ name: def.name, reached: reached(page, def.step) }));
}

function countOf(list: readonly StepFigure[], name: CopyKey): number | null {
  return list.find((figure) => figure.name === name)?.count ?? null;
}

export function pageLadderOf(all: readonly PublishedPage[], now: Date, visits: number | null = null): PageLadder | null {
  const pages = all.filter((page) => page.publishedAt <= now);
  if (pages.length === 0) return null;
  const readings = pages.map((page) => page.reading).filter((r): r is PageReading => r != null);
  const google = figures(GOOGLE, pages);
  const ai = figures(AI, pages);
  const showing = countOf(google, "draft.ladder.showing");
  return {
    live: pages.length,
    unread: pages.length - readings.length,
    google,
    ai,
    climbing: readings.filter((r) => verdict(r, now) === "climbing").length,
    visits,
    week1: (showing ?? 0) === 0 && pages.length > 1 ? { live: pages.length } : null,
    rows: pages.map((page) => ({
      id: page.id,
      title: page.title,
      href: page.draftId === undefined ? null : `/app/draft/${page.draftId}`,
      label: page.reading == null ? null : verdict(page.reading, now),
      google: highest(GOOGLE, page) ?? "draft.ladder.live",
      ai: highest(AI, page),
      measured: page.reading != null,
      dots: { google: dotsOf(GOOGLE, page), ai: dotsOf(AI, page) },
    })),
  };
}
