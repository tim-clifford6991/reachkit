// SPEC §7 (2026-09-20, #908) · issue #926 — the facts ReachKit may quote, on the live page's detail beside
// what the page says (`docs/SPEC.md §4 Your business`).
//
// #926: "Facts we can quote: the grounding passages
// (`src/lib/generate/pipeline/grounding.ts`) with source page and how many
// pages used each; a fact can be switched off."
//
// **Every passage on this card is the customer's own sentence.** The
// grounding read takes them off their measured pages word for word — §7's
// standing rule, "only passages read from the customer's own site, word for
// word and linked" — so the card's job is to show each one, say where it
// came from, and let them refuse it. Nothing here is generated and nothing
// is paraphrased.
//
// daisyUI in the route: `collapse`, `list`, `list-row`, `badge`, `btn`,
// `link`. A fold, as the board draws it. No library added.
//
// **A passage is prose, so it wraps; it is never a scroller.** A quoted
// sentence can run to a paragraph, and the one thing that must not happen to
// it is being cut off or hidden inside a pane a phone cannot reach into
// (`docs/DESIGN.md`'s no-overflow rule, and #947's keyboard rule for any
// pane that does scroll). So the passage is a block that folds, the page
// link under it folds at its own boundaries, and the row's control sits
// below both at 390 rather than beside them.
//
// **The address is mono and breaks anywhere** (`docs/DESIGN.md`, 2026-10-15,
// issue 1456): `font-mono break-all`, never `.num`, whose `nowrap` pushed a
// long address past the card and scrolled the whole page sideways at 390.
"use client";

import type React from "react";
import { Quote } from "lucide-react";
import { fill } from "@/lib/presentation/copy/fill";
import type { QuotableFact } from "@/lib/site-profile/business/types";
import { switchFactOffAction, switchFactOnAction } from "../../settings/business-actions";
import { BUSINESS_FACT_FIELD } from "../../settings/panel-state";
import { SAVED_BADGE_CLASS, useSetting } from "../../settings/panels/useSetting";
import { useWritable } from "../../_shell/writable";
import type { FactsWords } from "./words";

/** The page an address belongs to, as a reader reads it: the path, or the
 *  host where the path is the root. Not a second copy of the URL — the
 *  address itself is the link's text; this is only what a long one is cut
 *  to when it has to be. */
function shortAddress(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.pathname === "/" ? parsed.host : parsed.pathname;
  } catch {
    return url;
  }
}

function Fact(p: {
  fact: QuotableFact;
  writer: ReturnType<typeof useSetting> | null;
  words: FactsWords;
}): React.JSX.Element {
  const { fact, writer } = p;
  const action = fact.on ? switchFactOffAction : switchFactOnAction;

  return (
    <li
      className="list-row min-w-0 flex-wrap items-start gap-2"
      data-testid="business-fact"
      data-fact-on={fact.on ? "yes" : "no"}
    >
      <Quote size={16} strokeWidth={1.75} className="mt-1 text-base-content/70" aria-hidden />
      <div className="flex min-w-0 grow flex-col gap-1">
        <p className={`min-w-0 wrap-anywhere ${fact.on ? "" : "text-base-content/70 line-through"}`}>
          {fill(p.words["settings.business.facts.quote"], { passage: fact.passage })}
          {/* One page is its link alone; more say how many. */}
          {fact.pages > 1 ? (
            <span className="text-base-content/70"> {fill(p.words["settings.business.facts.pages"], { count: String(fact.pages) })}</span>
          ) : null}
        </p>
        <span className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
          <a
            className="link link-hover min-w-0 font-mono break-all"
            href={fact.url}
            target="_blank"
            rel="noreferrer"
          >
            {shortAddress(fact.url)}
          </a>
          {fact.on ? null : (
            <span className="badge badge-ghost badge-sm">
              {p.words["settings.business.facts.off"]}
            </span>
          )}
        </span>
      </div>
      {/* `list-row` is a grid: on a phone the control wraps under the passage, from `sm` it ends the row. */}
      {writer === null ? null : <form
        action={(form) => writer.press(action, form)}
        className="list-col-wrap col-start-2 w-full shrink-0 sm:col-start-3 sm:row-start-1 sm:w-auto"
      >
        <input type="hidden" name={BUSINESS_FACT_FIELD} value={fact.passage} />
        <button
          type="submit"
          className="btn btn-outline border-base-300 bg-base-100 text-primary min-h-11 w-full whitespace-nowrap sm:w-auto"
          disabled={writer.busy}
        >
          {writer.busy ? <span className="loading loading-spinner loading-xs" aria-hidden /> : null}
          {p.words[fact.on ? "settings.business.facts.switch-off" : "settings.business.facts.switch-on"]}
        </button>
      </form>}
    </li>
  );
}

export function FactsPanel(p: { facts: readonly QuotableFact[]; words: FactsWords }): React.JSX.Element {
  const writer = useSetting(p.words);
  // Where nothing may be written a fact is read, never switched.
  const writable = useWritable();

  return (
    <details className="collapse collapse-arrow card-border min-w-0 bg-base-100" data-testid="settings-business-facts">
      <summary className="collapse-title font-semibold">{p.words["settings.business.facts.title"]}</summary>
      <div className="collapse-content flex min-w-0 flex-col gap-4">
        {writer.saved ? <span className={SAVED_BADGE_CLASS}>{p.words["settings.answer.saved-badge"]}</span> : null}
        <p className="text-sm text-base-content/70 wrap-anywhere">
          {p.words["settings.business.facts.lead"]}
        </p>

        {p.facts.length === 0 ? (
          <p className="text-sm wrap-anywhere" data-testid="business-facts-none">
            {p.words["settings.business.facts.none"]}
          </p>
        ) : (
          <ul className="list bg-base-100 min-w-0 rounded-box">
            {p.facts.map((fact) => (
              <Fact key={fact.passage} fact={fact} writer={writable ? writer : null} words={p.words} />
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
