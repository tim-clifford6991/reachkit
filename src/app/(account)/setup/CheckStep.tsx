// docs/SPEC.md §5 Details — Check: what the scan
// read, as sections a founder opens only to change something. Each section
// holds the controls its own step held before, and saves to the same rows.
// daisyUI `collapse` on `<details>`, so a section opens without script.
"use client";

import type React from "react";
import type { Dispatch, SetStateAction } from "react";
import { Building, ChevronDown, CircleQuestionMark, MessageCircle, ShieldCheck, Users, type LucideIcon } from "lucide-react";
import { fill } from "@/lib/presentation/copy/fill";
import type { SetupWords } from "./words";
import { SiteMark } from "@/ui/SiteMark";
import { settledCategory, type SetupState } from "@/lib/market/setup/state";
import type { FounderAnswers } from "@/lib/site-profile/knowledge/types";
import type { SiteProfile } from "@/lib/site-profile/types";
import type { ResolveDomainResponse } from "@/app/api/setup/domain/route";
import type { BusinessDraft } from "./_setup/business";
import type { SetupQuestions } from "./_setup/facts";
import { BusinessPanel, Questions } from "./BusinessPanel";
import { MarketCard } from "./MarketCard";
import { RivalsCard } from "./RivalsCard";
import { VoiceCard } from "./VoiceCard";
import { QUIET } from "./frame";

// The board's thin, muted chevron (lucide), not daisyUI's heavier drawn arrow.
const SECTION = "group collapse min-w-0 border border-base-300 bg-base-100 shadow-(--shadow-card)";
const ICON = { strokeWidth: 1.75, size: 16, "aria-hidden": true } as const;
/** Punctuation between the domain and its count, not a sentence. */
const SEP = " · ";

export function CheckStep(p: {
  state: SetupState;
  setState: Dispatch<SetStateAction<SetupState>>;
  questions: SetupQuestions | null;
  competitorsMax: number;
  resolveDomain: (host: string) => Promise<ResolveDomainResponse | "signed_out">;
  pagesRead: number;
  /** Whether the profile read for this address kept the site's own logo. */
  hasLogo: boolean;
  draft: BusinessDraft;
  onDraft: (next: BusinessDraft) => void;
  job: string;
  onJob: (next: string) => void;
  answers: FounderAnswers;
  onAnswers: (next: FounderAnswers) => void;
  profile: SiteProfile | null;
  voice: string;
  onVoice: (next: string) => void;
  words: SetupWords;
}): React.JSX.Element {
  const market = settledCategory(p.state);
  const w = p.words;

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4" data-testid="setup-check">
      {p.pagesRead === 0 ? (
        <p className="rounded-box bg-base-200 px-4 py-3 text-sm" data-testid="setup-check-unread">
          {w["setup.check.unread"]}
        </p>
      ) : (
        <p
          className="flex min-w-0 items-center gap-2.5 rounded-field bg-base-200 px-4 py-3 text-sm"
          data-testid="setup-check-read"
        >
          {p.state.siteDomain === null ? null : <SiteMark domain={p.state.siteDomain} hasLogo={p.hasLogo} size={36} />}
          <span className="min-w-0 wrap-anywhere">
            <span className="num">{p.state.siteDomain}</span>
            {SEP}
            <strong>{fill(w["setup.check.pages"], { n: String(p.pagesRead) })}</strong>
          </span>
        </p>
      )}

      <Section id="business" icon={Building} title={w["setup.check.business"]} summary={p.job}>
        <p className="flex items-start gap-2 rounded-box bg-base-200 px-3 py-2 text-sm" data-testid="setup-business-assurance">
          <ShieldCheck {...ICON} size={20} className="shrink-0 text-base-content/70" />
          <span>{w["setup.business.assurance"]}</span>
        </p>
        <BusinessPanel draft={p.draft} onDraft={p.onDraft} job={p.job} onJob={p.onJob} words={w} />
      </Section>

      <Section
        id="market"
        icon={Users}
        title={w["setup.check.market"]}
        summary={
          market === null
            ? ""
            : fill(w["setup.check.market.summary"], { market, n: String(p.state.rivals.length) })
        }
      >
        <MarketCard state={p.state} setState={p.setState} questions={p.questions} words={w} />
        <RivalsCard
          rivals={p.state.rivals}
          suggestions={p.state.suggestions}
          ownDomain={p.state.siteDomain}
          max={p.competitorsMax}
          resolveDomain={p.resolveDomain}
          onRivals={(rivals) => p.setState((current) => ({ ...current, rivals }))}
          words={w}
        />
      </Section>

      <Section id="voice" icon={MessageCircle} title={w["setup.check.voice"]} summary={firstSentence(p.voice)}>
        <VoiceCard profile={p.profile} voice={p.voice} onVoice={p.onVoice} words={w} />
      </Section>

      <Section
        id="asks"
        icon={CircleQuestionMark}
        title={w["setup.business.questions"]}
        summary={w["setup.check.asks.summary"]}
      >
        <Questions answers={p.answers} onAnswers={p.onAnswers} words={w} />
      </Section>
    </div>
  );
}

/** One section: its name, what was read of it, and its controls when opened. */
function Section(p: {
  id: string;
  icon: LucideIcon;
  title: string;
  summary: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const summary = p.summary.trim();
  return (
    <details className={SECTION} data-testid={`setup-check-${p.id}`}>
      <summary className="collapse-title flex min-w-0 items-start gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-field bg-(--accent-bg) text-primary" aria-hidden>
          <p.icon strokeWidth={1.75} size={18} />
        </span>
        <span className="flex min-w-0 flex-col gap-1">
          <strong className="text-(length:--t-body) leading-8 font-bold">{p.title}</strong>
          {summary === "" ? null : <span className={`wrap-anywhere ${QUIET}`}>{summary}</span>}
        </span>
        <ChevronDown
          aria-hidden
          size={20}
          strokeWidth={1.75}
          className="ms-auto mt-1.5 shrink-0 text-base-content/70 transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="collapse-content grid min-w-0 grid-cols-1 gap-4">{p.children}</div>
    </details>
  );
}

/** The voice's first sentence, as the section's one-line summary. */
function firstSentence(text: string): string {
  const trimmed = text.trim();
  return /^.*?[.!?](?=\s|$)/.exec(trimmed)?.[0] ?? trimmed;
}
