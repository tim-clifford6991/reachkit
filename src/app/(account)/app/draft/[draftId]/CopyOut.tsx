// SPEC §7 — "one serialiser for screen, copy-as-HTML and copy-as-Markdown": the page as its readers get it, buyer questions
// included. The Markdown is otherwise the customer's own text, verbatim.
//
// The clipboard may not be there, so the press says whether the copy happened.
"use client";

import type React from "react";
import { Copy } from "lucide-react";
import { markdownWithFaq, type FaqEntry } from "@/lib/publish/render/faq";
import { toHtml } from "@/lib/publish/render/markdown";
import { say } from "../../../../_toast/say";
import { faqWords, pageBlocks } from "./PublishedPageView";
import type { DraftWords } from "./words";

export function CopyOut(p: { bodyMd: string; faq: readonly FaqEntry[]; words: DraftWords }): React.JSX.Element {
  async function copyText(text: string): Promise<void> {
    const done = await Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(() => true, () => false);
    say(p.words[done ? "draft.copy.done" : "draft.copy.failed"], done ? "ok" : "bad");
  }
  return (
    // Two ghosts at the foot of the Decide panel (board `R12-6-Page`): the
    // group carries its own name.
    <div
      className="flex flex-wrap gap-1"
      role="group"
      aria-label={p.words["draft.copy.title"]}
      data-testid="draft-copy-out"
    >
      <button
        type="button"
        className="btn btn-sm btn-ghost"
        data-testid="draft-copy-markdown"
        onClick={() => void copyText(markdownWithFaq(p.bodyMd, p.faq, faqWords(p.words)))}
      >
        <Copy size={14} strokeWidth={1.75} aria-hidden />
        {p.words["draft.copy.markdown"]}
      </button>
      <button
        type="button"
        className="btn btn-sm btn-ghost"
        data-testid="draft-copy-html"
        onClick={() => void copyText(toHtml(pageBlocks(p.bodyMd, p.faq, p.words)))}
      >
        <Copy size={14} strokeWidth={1.75} aria-hidden />
        {p.words["draft.copy.html"]}
      </button>
    </div>
  );
}
