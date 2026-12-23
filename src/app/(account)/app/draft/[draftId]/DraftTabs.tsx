// SPEC §7 *This week and a page's screen* — which tabs a page has: each is drawn only where the page has something to put in it.
"use client";

import type React from "react";
import { fill } from "@/lib/presentation/copy/fill";
import { PageSources } from "../../calendar/PageSources";
import type { SourcesModel } from "../../calendar/week-screen";
import { checkList } from "./checks";
import { NO_LINK_RECORD, linksOnPage, pageLinksEmpty } from "./links-panel";
import { HowItsDoing } from "./LivePage";
import type { DraftView } from "./model";
import { PageTabs, type PageTab } from "./PageTabs";
import { ChecksCard, LinksCard, SearchFacts, SearchResult, WhatAddsCard } from "./ReviewCards";
import type { DraftBuffer } from "./useDraftText";
import type { DraftWords } from "./words";

export function DraftTabs(p: {
  view: DraftView;
  draft: DraftBuffer;
  grounded: boolean;
  live: DraftView["live"];
  stopped: boolean;
  /** The Page tab's panel: the page, or its editor. */
  page: React.ReactNode;
  facts?: React.ReactNode;
  reads?: React.ReactNode;
  google?: React.ReactNode;
  sources: SourcesModel | null;
  volumeLine: string | null;
  words: DraftWords;
}): React.JSX.Element {
  const { view, live, stopped, grounded } = p;
  const { text, claim, recordedChecks } = p.draft;
  const checks = checkList({ grounded, claim, recorded: recordedChecks });
  const links = linksOnPage(text.bodyMd, { domain: view.domain, record: view.linkRecord ?? NO_LINK_RECORD });
  const tabs: PageTab[] = [
    { id: "page", label: p.words["draft.tab.page"], panel: p.page },
    ...(live === null ? [] : [{ id: "doing", label: p.words["draft.tab.doing"], panel: (
            <>
              <HowItsDoing live={live} google={p.google} stopped={stopped} timeZone={view.timeZone} words={p.words} />
              {p.reads}
            </>
          ) }]),
    ...(checks.rows.length === 0
      ? []
      : [
          // A re-check still running says so, rather than a count that is about to change.
          claim.state === "outstanding"
            ? { id: "checks", label: p.words["draft.claim.outstanding"], panel: <ChecksCard list={checks} words={p.words} /> }
            : checks.counts === null
            ? { id: "checks", label: p.words["draft.checks.title"], panel: <ChecksCard list={checks} words={p.words} /> }
            : {
                id: "checks",
                label: fill(p.words["draft.tab.checks"], { passed: checks.counts.passed, asked: checks.counts.total }),
                name: fill(p.words["draft.tab.checks.name"], { passed: checks.counts.passed, asked: checks.counts.total }),
                panel: <ChecksCard list={checks} words={p.words} />,
              },
        ]),
    {
      id: "search",
      label: p.words["draft.tab.search"],
      panel: (
        <>
          <SearchResult title={text.title} description={text.description} publisher={view.publisher} words={p.words} />
          {view.target.kind === "target" && p.volumeLine !== null ? <SearchFacts target={view.target} volume={p.volumeLine} words={p.words} /> : null}
        </>
      ),
    },
    ...(p.sources === null && p.facts === undefined
      ? []
      : [
          {
            id: "sources",
            label: p.words["draft.tab.sources"],
            panel: (
              <>
                {p.sources === null ? null : <PageSources sources={p.sources} draftId={view.draftId} picked={null} words={p.words} />}
                {p.facts}
              </>
            ),
          },
        ]),
    ...(view.adds === undefined ? [] : [{ id: "adds", label: p.words["draft.tab.adds"], panel: <WhatAddsCard adds={view.adds} words={p.words} /> }]),
    ...(pageLinksEmpty(links) ? [] : [{ id: "links", label: p.words["draft.tab.links"], panel: <LinksCard links={links} words={p.words} /> }]),
  ];

  return <PageTabs label={p.words["draft.tabs.label"]} tabs={tabs} />;
}
