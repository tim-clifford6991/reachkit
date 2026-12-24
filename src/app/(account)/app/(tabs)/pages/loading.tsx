// DESIGN *Pages* — the wait: the same head, the cards' boxes, then the table's.
import type React from "react";
import { copy } from "@/lib/presentation/copy";
import { Box, CardSkeleton, Waiting } from "../../_shell/skeletons";
import { OVERVIEW, PAGES_CARDS, PAGES_HEAD } from "../../_overview/frame";
import { BackToOverview } from "../../_overview/Tiles";

export default function PagesLoading(): React.JSX.Element {
  return (
    <div className={OVERVIEW} data-testid="pages-waiting">
      <header className={PAGES_HEAD}>
        <div className="min-w-0">
          <BackToOverview />
          <h1>{copy("overview.tile.short.pages")}</h1>
        </div>
        <Box className="h-5 w-56 max-w-full" />
      </header>
      <Waiting testId="pages-cards-skeleton" className={PAGES_CARDS}>
        {[0, 1, 2, 3].map((i) => (
          <Box key={i} className="h-20 w-full lg:h-24" />
        ))}
      </Waiting>
      <CardSkeleton testId="live-pages-skeleton" rows={8} />
    </div>
  );
}
