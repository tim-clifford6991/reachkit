// SPEC §7 *This week* — a planned day's why and what has been read for it, and what a written page adds: every
// sentence from the reason, evidence and draft the week already read, at 0¢. A field not stored says nothing.
import { hostOf } from "@/lib/host";
import { copy } from "@/lib/presentation/copy";
import type { Evidence, PlanReason } from "@/lib/opportunities/types";
import { whyOf } from "@/lib/opportunities/why";
import { formatCount } from "@/lib/presentation/format";

/** One sentence; `link` is a passage inside it that opens its source, with the words that follow it. */
export interface ReasonRow {
  text: string;
  link: { words: string; href: string; after: string } | null;
}

export interface ResearchModel {
  counts: { label: string; value: string }[];
  /** Said in the counts' place where the research is waiting or thin. */
  line: string | null;
  label: string;
  pages: { host: string; url: string }[];
  later: string;
}

export interface Brief {
  reasons: ReasonRow[];
  research: ResearchModel | null;
}

const row = (text: string): ReasonRow => ({ text, link: null });

/** The fit fact the topic was judged on, its passage linked to the page that says it. */
function fitFactRow(evidence: Evidence): ReasonRow | null {
  const fact = evidence.family === "write" || evidence.family === "earn" ? evidence.fitFact : null;
  if (fact == null || fact.text.trim() === "") return null;
  const mark = "\u0000";
  const [before = "", after = ""] = copy("calendar.reason.fit-fact", { passage: mark }).split(mark);
  if (fact.source.kind !== "page") return row(`${before}${fact.text}${after}`);
  return { text: before, link: { words: fact.text, href: fact.source.url, after } };
}

function researchOf(research: PlanReason["research"], search: string, writing: boolean): ResearchModel | null {
  if (research === undefined) return null;
  const hosts = new Map<string, string>();
  for (const url of research.urls) {
    const host = hostOf(url);
    if (host !== "" && !hosts.has(host)) hosts.set(host, url);
  }
  const counted = research.state === "met" || research.state === "at_margin";
  const counts = (
    [
      ["calendar.pane.research.pages", research.R],
      ["calendar.pane.research.questions", research.Q],
      ["calendar.pane.research.figures", research.F],
    ] as const
  ).flatMap(([key, n]) => (counted && typeof n === "number" ? [{ label: copy(key), value: formatCount(n) }] : []));
  return {
    counts,
    // Writing starts only after the read, so the commit's "still reading" snapshot is no longer true.
    line: research.state === "queued" ? (writing ? null : copy("calendar.pane.research.queued")) : research.state === "short" ? copy("calendar.pane.research.short") : null,
    label: copy("calendar.pane.research.list.label", { search }),
    pages: [...hosts].map(([host, url]) => ({ host, url })),
    later: copy("calendar.pane.research.later"),
  };
}

/** A planned page's why, with the passage of the business's own it builds on, and what has been read for it. */
export function briefOf(plan: { reason: PlanReason | null; evidence: Evidence } | undefined, search: string, writing = false): Brief {
  if (plan === undefined) return { reasons: [], research: null };
  return { reasons: [...whyOf(plan.reason).map(row), ...[fitFactRow(plan.evidence)].filter((each) => each !== null)], research: researchOf(plan.reason?.research, search, writing) };
}

/** What a written page adds (`addsOn`); `null` where that was not measured or it adds none. */
export function addsLine(specifics: readonly string[] | null): string | null {
  if (specifics === null || specifics.length === 0) return null;
  return specifics.length === 1 ? copy("calendar.pane.adds.one") : copy("calendar.pane.adds", { n: formatCount(specifics.length) });
}
