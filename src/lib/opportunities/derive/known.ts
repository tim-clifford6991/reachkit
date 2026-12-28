// SPEC §7 *Known content*: the pages the site has near a topic's words. A hint: readiness holds the topic
// `destination_cannot_address` until the pass's same-question judgement says no such page answers it.
import { REFRESH_MIN_AGE_DAYS } from "@/lib/config/constants";
import { DAY_MS } from "@/lib/scan/weekly/week";
import type { Opportunity } from "../types";
import type { Candidate } from "./candidate";

export interface KnownContentGate {
  /** Whether readiness will hold this candidate for a page near its words, so no fit or title is bought for it. */
  held: (candidate: Candidate) => Promise<boolean>;
  /** The live pages near this topic's words, each by what the judgement is asked of it (`askedAs`). */
  near: (row: Pick<Opportunity, "targetQuery" | "title" | "absorbedQueries">) => Promise<string[]>;
}

/** §6's floor, the one comparison against `REFRESH_MIN_AGE_DAYS`: a page exactly that old is past it. */
export const pastRefreshFloor = (publishedAt: Date, at: Date): boolean => at.getTime() - publishedAt.getTime() >= REFRESH_MIN_AGE_DAYS * DAY_MS;
