// The Plan's client components get their sentences from here, on the server: a client module that reads the registry
// ships all of it.
import { wordsOf } from "@/lib/presentation/copy";
import type { Words } from "@/lib/presentation/copy/fill";
import { ACTION_KEYS } from "./actions";
import { DAY_STATE_COPY_KEY } from "./stages";
import { STOP_KEYS } from "./take-down-words";

export const SOURCES_KEYS = [
  "draft.live.new-tab", "calendar.sources.show-in-page", "calendar.sources.filter.label", "calendar.sources.filter.all",
  "calendar.sources.filter.site", "calendar.sources.filter.public", "calendar.sources.close",
] as const;
export type SourcesWords = Words<(typeof SOURCES_KEYS)[number]>;
const DAY_KEYS = ["calendar.card.update", "calendar.chip.new", ...Object.values(DAY_STATE_COPY_KEY)] as const;
export const dayWords = () => wordsOf(DAY_KEYS);
export type DayWords = ReturnType<typeof dayWords>;
export const calendarWords = () =>
  wordsOf([
    ...SOURCES_KEYS, ...DAY_KEYS, ...ACTION_KEYS, ...STOP_KEYS, "calendar.spares.title", "calendar.spares.note", "calendar.pages.link",
    "calendar.day.held-for-fix.link", "calendar.week.next", "draft.back", "calendar.pane.search.heading", "calendar.week.stop",
    "calendar.answer.skip", "calendar.answer.veto", "calendar.answer.regenerate", "calendar.answer.refused", "calendar.pane.body.label",
    "calendar.pane.why.heading", "calendar.pane.research.heading",
  ]);
export type CalendarWords = ReturnType<typeof calendarWords>;
