// The one statement of when the next page publishes.
import { copy } from "../copy/index.ts";
import { HELD_COPY_KEY, type PageHold } from "./holds.ts";

/** What holds publishing back, or what happens next where nothing does: the next page with its moment, a page still being
 *  written or ready without one, the next planned topic, or the Monday check, which always has a date. */
export type NextPublish =
  | { tag: "held"; by: PageHold }
  | { tag: "scheduled"; at: string }
  | { tag: "writing" | "ready" | "topic"; on: string }
  | { tag: "monday-check"; on: string };

/** The one statement of when the next page publishes. A hold is stated alone, never beside an event. */
export function nextPublishStatement(next: NextPublish): string {
  if (next.tag === "held") return copy(HELD_COPY_KEY[next.by]);
  const { tag, ...vars } = next;
  return copy(`next-publish.${tag}`, vars);
}
