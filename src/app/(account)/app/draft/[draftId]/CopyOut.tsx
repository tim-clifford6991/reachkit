// SPEC §7 — "one serialiser for screen, copy-as-HTML and copy-as-Markdown".
//
// Two controls, always rendered: for a draft and for a published page, on
// every destination. The customer's words are theirs whatever they are
// bound for.
//
// The Markdown handed over is the body **verbatim**; the HTML is the same
// body through `markdown.ts`, unclassed — the bytes the hosted template
// publishes. One renderer, so what is copied and what goes live cannot
// differ.
//
// The clipboard is the browser's and may not be there (an insecure origin, a
// browser that withholds it), so the press says whether the copy happened.
"use client";

import type React from "react";
import { Copy } from "lucide-react";
import { renderMarkdownHtml } from "@/lib/publish/render/markdown";
import { say } from "../../../../_toast/say";
import type { DraftWords } from "./words";

export function CopyOut(p: { bodyMd: string; words: DraftWords }): React.JSX.Element {
  async function copyText(text: string): Promise<void> {
    const done = await Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(() => true, () => false);
    say(p.words[done ? "draft.copy.done" : "draft.copy.failed"], done ? "ok" : "bad");
  }
  return (
    // Two ghosts at the foot of the Decide panel (board `R12-6-Page`): the
    // group carries the name its old card heading used to.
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
        onClick={() => void copyText(p.bodyMd)}
      >
        <Copy size={14} strokeWidth={1.75} aria-hidden />
        {p.words["draft.copy.markdown"]}
      </button>
      <button
        type="button"
        className="btn btn-sm btn-ghost"
        data-testid="draft-copy-html"
        onClick={() => void copyText(renderMarkdownHtml(p.bodyMd, (key) => p.words[key]))}
      >
        <Copy size={14} strokeWidth={1.75} aria-hidden />
        {p.words["draft.copy.html"]}
      </button>
    </div>
  );
}
