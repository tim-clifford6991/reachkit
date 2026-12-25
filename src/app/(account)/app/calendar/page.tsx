// SPEC §7 *This week*, at `/app/calendar`: one card a day and the pane a
// card opens, its spares and one link to the live pages under the cards.
//
// The screen reads the week once — `readWeek`, request-cached — builds the
// one screen model from it (`weekScreen`), and hands that to the one client
// component that owns which day the pane is on. The head paints from the week
// alone; the bodies of the week's written pages are read and rendered on the
// server behind `PlanSkeleton`, so the head never waits on them.
//
// **`Suspense`**: `nuqs` reads the query string through Next's own
// `useSearchParams`, which a client component may only do inside a boundary
// (`01-app/03-api-reference/04-functions/use-search-params.md`).
// `PlanSkeleton` holds its place — the same boxes `loading.tsx` draws.
//
// It declares no `Surface`: the shell's layout owns this route's screen
// root (`../layout.tsx`).
import type React from "react";
import { Suspense } from "react";
import type { Metadata } from "next";
import { copy } from "@/lib/presentation/copy";
import { CalendarView } from "./CalendarView";
import { calendarWords } from "./words";
import { PlanHead } from "./PlanHead";
import { PlanSkeleton } from "./PlanSkeleton";
import { PLAN } from "./frame";
import { planToday, readPlanHead, readPlanPublished, readStalledWeek, readSupplyNotice, readWeek, readWeekBodies, type PlanHeadFacts } from "./provider";
import type { WeekModel } from "./month";
import type { PublishedRead } from "@/lib/measure/published";
import { stalledLine, supplyLine } from "./supply";
import { readOnboarding } from "../_shell/onboarding";
import { FirstPageNotice } from "../_shell/OnboardingStatus";
import { SupplyNotice } from "./SupplyNotice";
import { demoteHeadings, labelledIn, parseMarkdown, toHtml } from "@/lib/publish/render/markdown";
import { DRAFT_BODY_CLASSES } from "../draft/[draftId]/present";
import { headOf, weekScreen, writtenDrafts } from "./week-screen";
import { addsOn } from "@/lib/generate/pipeline/adds";
import { addsLine } from "./brief";
import { bracketed, numbered, pageCitations, type PageCitations } from "@/lib/generate/citations";
import { inDemo, spare } from "../_session/demo";

/** /app/calendar's own `<title>`. */
export const metadata: Metadata = { title: copy("meta.app.plan.title") };

export default async function CalendarPage(): Promise<React.JSX.Element> {
  // Started before the week is awaited and awaited in their own boundaries below, so none holds it.
  for (const read of [readSupplyNotice(), readStalledWeek()]) read.catch(() => null);
  const [week, onboarding, head, published] = await Promise.all([planToday().then(readWeek), readOnboarding(), readPlanHead(), readPlanPublished().catch(spare(null))]);
  return (
    <div className={PLAN}>
      {/* The head's timed line offers a stop, which the demo has not. */}
      <PlanHead words={headOf(inDemo() ? { ...head, publishTime: null } : head, week)} />

      <FirstPageNotice state={onboarding} />
      {/* §7's one statement of supply, at the screen's top and nowhere else. */}
      <Suspense fallback={null}>
        <Supply timeZone={week.timeZone} />
      </Suspense>
      {/* Why pages stall, as one line under the statement of supply. */}
      <Suspense fallback={null}>
        <Stalled />
      </Suspense>
      <Suspense fallback={<PlanSkeleton />}>
        <Week week={week} head={head} published={published} />
      </Suspense>
    </div>
  );
}

/** The cards and the pane, which wait on the week's bodies and their render. */
async function Week({ week, head, published }: { week: WeekModel; head: PlanHeadFacts; published: PublishedRead | null }): Promise<React.JSX.Element> {
  const read = await readWeekBodies(writtenDrafts(week)).catch(spare(null));
  const sources = new Map<string, PageCitations>([...(read ?? [])].map(([id, row]) => [id, pageCitations(row)]));
  const adds = new Map([...(read ?? [])].map(([id, row]) => [id, addsLine(addsOn(row.meta, row.bodyMd))] as const));
  const screen = weekScreen({ week, head, published, bodies: read === null ? null : new Set(read.keys()), sources, adds });
  const bodies = Object.fromEntries(
    [...(read ?? [])].map(([id, row]) => {
      const blocks = demoteHeadings(labelledIn(parseMarkdown(row.bodyMd), copy));
      const cited = sources.get(id);
      const entries = [...screen.cards, ...screen.nextWeek].find((card) => card.pane.kind === "page" && card.pane.draftId === id)?.pane;
      const named = entries?.kind === "page" ? (entries.sources?.entries ?? []) : [];
      // The one serialiser escapes every text node, so its HTML is safe to set as is; the numbers are the app's only.
      const html =
        cited?.kind === "matched"
          ? numbered(toHtml(bracketed(blocks, cited.citations.sentences), DRAFT_BODY_CLASSES), (n) => {
              const entry = named.find((e) => e.n === n);
              return { site: entry?.kind === "site", name: entry?.name ?? String(n) };
            })
          : toHtml(blocks, DRAFT_BODY_CLASSES);
      return [id, <div key={id} className="min-w-0 break-words" dangerouslySetInnerHTML={{ __html: html }} />];
    })
  );
  return <CalendarView week={week} screen={screen} bodies={bodies} anyLive={(published?.pages?.length ?? 0) > 0} words={calendarWords()} />;
}

/** At most one statement: the precedence between the three arms is the engine's. */
async function Supply({ timeZone }: { timeZone: string }): Promise<React.JSX.Element | null> {
  const line = supplyLine(await readSupplyNotice(), timeZone);
  return line === null ? null : <SupplyNotice line={line} />;
}

async function Stalled(): Promise<React.JSX.Element | null> {
  const line = stalledLine(await readStalledWeek());
  return line === null ? null : (
    <p className="min-w-0 text-sm wrap-anywhere" data-testid="calendar-stalled">
      {line}
    </p>
  );
}
