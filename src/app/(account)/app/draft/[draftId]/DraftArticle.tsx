// SPEC §7 *This week and a page's screen* — the page as it publishes, with the recorded fact and its source line. The body is never
// truncated, and the highlight follows the text: a fact an edit removed is printed below instead.
"use client";

import type React from "react";
import { formatDate } from "../../_shell/format";
import type { DraftView } from "./model";
import { PublishedPageView } from "./PublishedPageView";
import type { DraftWords } from "./words";

export function DraftArticle(p: { view: DraftView; bodyMd: string; faq: DraftView["faq"]; grounded: boolean; words: DraftWords }): React.JSX.Element {
  const { view, bodyMd, grounded } = p;
  const hasGrounding =
    view.grounded.passage !== "" ||
    view.grounded.url !== "" ||
    view.grounded.readAt !== null;

  /** Where and when the fact was read; no part is drawn without its value. */
  const sourceLine =
    view.grounded.url === "" && view.grounded.readAt === null ? null : (
      <p
        className="my-2 flex flex-wrap gap-2 text-xs opacity-70"
        data-testid="draft-grounded"
      >
        {view.grounded.url === "" ? null : (
          <span className="min-w-0 max-w-full">
            <a
              href={view.grounded.url}
              className="link font-mono break-all"
              data-testid="draft-grounded-url"
            >
              {view.grounded.url}
            </a>
          </span>
        )}
        {view.grounded.readAt === null ? null : (
          <span className="num" data-testid="draft-grounded-read-at">
            {formatDate(view.grounded.readAt, view.timeZone)}
          </span>
        )}
      </p>
    );

  return (
    <>
      <PublishedPageView
        title={view.shownTitle}
        bodyMd={bodyMd}
        faq={p.faq}
        grounded={view.grounded}
        publisher={view.publisher}
        // Nothing of ours belongs inside the frame, so the generated-content label stays in the head.
        source={sourceLine}
        // A live or stopped page is no preview.
        {...(view.takeDown === null ? { caption: p.words["draft.preview.caption"] } : {})}
        words={p.words}
      />
      {hasGrounding && !grounded ? (
        <section
          className="flex flex-col gap-1"
          data-testid="draft-grounded-dropped"
        >
          <h2 className="eyebrow">{p.words["draft.grounded.title"]}</h2>
          <p className="min-w-0 break-words" data-testid="draft-grounded-fact">
            {view.grounded.passage}
          </p>
          {sourceLine}
        </section>
      ) : null}
    </>
  );
}
