// SPEC §4 — the page waiting for review, as the Overview tab leads with it: the page the shell's
// *Waiting for you* card names, its opening as readers will see it, and the address it goes live
// at.

import type { PageHold } from "@/lib/presentation/stopped";

/** One page in review, as `store.ts` reads it. */
export interface WaitingPageFacts {
  draftId: string;
  /** The customer's own words for their page, never a sentence composed here. */
  title: string;
  /** When it publishes if the customer does nothing; `null` where nothing publishes it on a clock. */
  goesLiveAt: Date | null;
  /** What holds it, stated where its time would be. */
  held: PageHold | null;
  /** Whether this page updates one the site already has (SPEC §7) rather than adding a new one. */
  update: boolean;
  /** The first lines of the body, as readers will see them; empty before the page is written. */
  lead: string;
  /** The address readers reach it at, where the destination has one of its own; never an empty string. */
  readerHost: string | null;
  /** When the site's first page entered review; absent on every later page. */
  arrived?: Date;
  /** Whether it is the free page, which the customer read before they paid. */
  free: boolean;
}

export interface WaitingPage extends WaitingPageFacts {
  /** The one address both controls act on: *Read it* opens it, *Stop this page* moves it. */
  href: string;
}

export function readWaitingPage(facts: WaitingPageFacts): WaitingPage {
  return { ...facts, href: `/app/draft/${facts.draftId}` };
}
