// SPEC §4: the wait — the same head, then a box per block in the same two columns.
import type React from "react";
import { copy } from "@/lib/presentation/copy";
import { CardSkeleton } from "../_shell/skeletons";
import { CARD_COLUMN, CARD_GRID, CARD_LEAD } from "../settings/frame";

export default function BusinessLoading(): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="business-waiting">
      <header className="flex min-w-0 flex-col gap-1">
        <h1>{copy("shell.nav.business")}</h1>
        <p className={CARD_LEAD}>{copy("business.lead")}</p>
      </header>
      <div className={CARD_GRID}>
        {[["basics", "reach", "offers"], ["asks", "pages"]].map((column) => (
          <div key={column[0]} className={CARD_COLUMN}>
            {column.map((id) => <CardSkeleton key={id} testId={`business-${id}-skeleton`} rows={4} />)}
          </div>
        ))}
      </div>
    </div>
  );
}
