// SPEC §4 — the page's one line on Google, from the On Google tile's own row, so this screen and the lists say the same.
import type React from "react";
import { Suspense } from "react";
import { googleStateOf } from "@/lib/measure/ladder";
import type { PageReading } from "@/lib/measure/page-reading";
import { googleWords } from "../../_overview/place-words";
import { readTiles } from "../../_overview/tiles-provider";
import { formatShortDay } from "../../_shell/format";
import { readNextDueOn } from "../../_shell/provider";

interface Asked {
  draftId: string;
  reading: PageReading | null;
  timeZone: string;
}

async function Line(p: Asked): Promise<React.JSX.Element> {
  const [tiles, due] = await Promise.all([readTiles(), readNextDueOn()]);
  const id = tiles?.pages.pages.find((page) => page.draftId === p.draftId)?.id;
  // A version the lists no longer name, or lists that could not be read: the page's own reading speaks.
  const row = tiles?.google.rows.find((each) => each.id === id) ?? { reading: p.reading, state: googleStateOf(p.reading, false), line: { kind: "unread" as const }, takesTurns: false };
  return <>{googleWords(row, formatShortDay(due, p.timeZone), p.timeZone)}</>;
}

export function GoogleLine(p: Asked): React.JSX.Element {
  return (
    <Suspense fallback={<span className="skeleton inline-block h-4 w-48 max-w-full" />}>
      <Line {...p} />
    </Suspense>
  );
}
