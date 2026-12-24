// SPEC §7 (2026-09-20, issue 929) — how a published body is dressed on the
// customer's own domain.
//
// Its own module, beside the route rather than inside it, for two reasons:
// a `page.tsx` is a file Next reads exports off, so it is not a place to
// hang a constant; and a proof or a suite that wants to measure a block
// this map dresses needs somewhere to import it from.
import { MARK_CLASS } from "@/app/(account)/app/draft/[draftId]/present";
import type { HtmlClasses } from "@/lib/publish/render/markdown";

/** A bulleted list inside a `not-prose` box keeps the markers `prose` gives the rest. */
const BOX_LISTS = "[&_ul]:list-disc [&_ul]:space-y-3 [&_ul]:pl-5";

/** An ordered list is steps: each item a card, its number drawn by CSS and
 *  hidden from a screen reader. */
const STEPS =
  "not-prose my-6 grid gap-4 sm:grid-cols-2 [counter-reset:step] " +
  "*:relative *:rounded-box *:border *:border-base-300 *:bg-base-200 *:p-4 *:pl-14 *:[counter-increment:step] " +
  "*:before:absolute *:before:top-4 *:before:left-4 *:before:grid *:before:size-7 *:before:place-items-center " +
  "*:before:rounded-full *:before:bg-base-content *:before:text-sm *:before:font-bold *:before:text-base-100 " +
  "*:before:content-[counter(step)_/_'']";

/** A bulleted list after its lead-in sentence is a checklist: a tick drawn by
 *  CSS and hidden from a screen reader. The tick is out of the flow, so the item's
 *  words, bold and links stay one run of text. */
const CHECKLIST =
  "list-none ps-0 my-6 divide-y divide-base-300 " +
  "*:my-0 *:relative *:ps-9 *:py-4 *:first:pt-0 " +
  "*:before:absolute *:before:start-0 *:before:mt-0.5 *:before:grid *:before:size-6 *:before:place-items-center *:before:rounded-full " +
  "*:before:bg-base-200 *:before:text-sm *:before:font-bold *:before:text-base-content " +
  "*:before:content-['✓'_/_'']";

/** The box a wide table scrolls in: a shadow on each edge with more behind it, covered
 *  by the page's ground where the table ends. */
const SCROLL_EDGES =
  "overflow-x-auto " +
  "[background:linear-gradient(to_right,var(--color-base-100)_50%,transparent)_left/3rem_100%_no-repeat_local,linear-gradient(to_left,var(--color-base-100)_50%,transparent)_right/3rem_100%_no-repeat_local,linear-gradient(to_right,var(--ink-3),transparent)_left/0.5rem_100%_no-repeat,linear-gradient(to_left,var(--ink-3),transparent)_right/0.5rem_100%_no-repeat]";

/**
 * What `prose` does not decide, and this page does (issue 929).
 *
 * Everything a body's ordinary elements look like is `prose`'s now, in this
 * theme's own colours — daisyUI 5 maps every `--tw-prose-*` to a
 * `--color-*` slot, so there is no palette here and no class table to keep.
 * What is left is what `prose` has no opinion about:
 *
 *  · `tableWrap` — SPEC §7's table scrolls **inside its own box**, so a
 *    price table on a phone moves rather than taking the page sideways
 *    with it. §2.2's own rule for every table, and the one scroll
 *    container `tests/ui/layout/checks.ts` has always allow-listed.
 *  · `mark` — the grounded passage's mint (`MARK_CLASS`), shared with the
 *    draft screen so the fact reads the same in both places.
 *  · `pre` — stated rather than left to `prose`, whose default ground is
 *    `--color-neutral`, a slot this theme does not define (`themes: false`
 *    plus our own one-theme block). An undefined slot is an invalid
 *    declaration and a code block with no ground at all.
 *  · `answer` and its eyebrow — SPEC §7's short-answer box. The box is
 *    the sunk ground the approved viewer draws (`R2-VW-C`); the eyebrow is
 *    `.eyebrow`, the product's own rung. `not-prose` on the box, because
 *    `prose` would put a paragraph's own top margin inside it.
 *
 * Nothing here is the primary colour: the product's colour would be our
 * branding on a stranger's domain.
 */
export const HOSTED_BODY_CLASSES: HtmlClasses = Object.freeze({
  tableWrap: SCROLL_EDGES,
  // From four columns a table keeps 36rem, the widest that fits the reading column at 768, and its
  // box moves; a narrower one shares a phone's width, a long word hyphenated.
  table: "has-[th:nth-child(4)]:min-w-[36rem] max-sm:not-has-[th:nth-child(4)]:table-fixed max-sm:not-has-[th:nth-child(4)]:hyphens-auto",
  ol: STEPS,
  checklist: CHECKLIST,
  pre: "bg-base-200 rounded-box overflow-x-auto p-3",
  mark: MARK_CLASS,
  answer: `not-prose bg-base-200 rounded-box my-6 p-5 ${BOX_LISTS}`,
  answerLabel: "eyebrow mb-2",
  // The key takeaways (SPEC §7, 2026-09-29, D4): outlined, so two grey boxes never stack.
  takeaways: `not-prose border border-base-300 rounded-box my-6 p-5 ${BOX_LISTS}`,
  takeawaysLabel: "eyebrow mb-2",
});

/**
 * Related guides at an article's foot (SPEC §7, 2026-09-29, issue 1140):
 * the block `guidesBlock()` mints, drawn outside `prose` as a row of cards —
 * three across from `sm`, one a line on a phone. The whole card is the
 * link, and it lifts no colour of ours.
 */
export const HOSTED_GUIDES_CLASSES: HtmlClasses = Object.freeze({
  guides: "mt-10",
  guidesLabel: "eyebrow mb-3",
  ul: "grid gap-4 sm:grid-cols-3",
  li: "card card-border bg-base-100",
  a: "card-body text-base-content link-hover p-4 text-sm font-bold",
});
