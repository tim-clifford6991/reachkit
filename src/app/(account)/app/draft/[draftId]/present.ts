// SPEC §7 — how a page's Markdown is dressed in This Week's pane: Tailwind's scale on each element, handed to the one
// renderer (`toHtml`).
import type { HtmlClasses } from "@/lib/publish/render/markdown";

/** The grounded passage's tint, in the success family: a grounded fact is a check that passed. `--ok-bg` and `--ok-line` reach
 *  no daisyUI slot, so they are read by name; the ink is stated, as the browser's own is near-black on a dark ground. */
export const MARK_CLASS = "bg-[var(--ok-bg)] text-base-content ring-1 ring-[var(--ok-line)] rounded px-1";

/** `pre` scrolls inside its own box, so a long code line never pushes the document sideways. */
export const DRAFT_BODY_CLASSES: HtmlClasses = Object.freeze({
  h1: "mt-6 mb-2 text-2xl font-semibold",
  h2: "mt-6 mb-2 text-xl font-semibold",
  h3: "mt-5 mb-2 text-lg font-semibold",
  h4: "mt-4 mb-1 text-base font-semibold",
  h5: "mt-4 mb-1 text-base font-semibold",
  h6: "mt-4 mb-1 text-sm font-semibold",
  p: "my-3 leading-relaxed",
  ul: "my-3 list-disc pl-6",
  ol: "my-3 list-decimal pl-6",
  li: "my-1",
  blockquote: "border-base-300 my-4 border-l-4 pl-4 italic",
  pre: "bg-base-200 rounded-box my-4 overflow-x-auto p-3",
  code: "num text-sm",
  hr: "border-base-300 my-6",
  a: "link",
  mark: MARK_CLASS,
  strong: "font-semibold",
  em: "italic",
});

