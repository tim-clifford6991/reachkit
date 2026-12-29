// SPEC §4 *Your business*: "What We Know About Your Business" as one picture: who the business is, its buyers and what it
// offers, each answer changed in its own dialog. The customer's corrections choose the next pass's searches and write the pages (`profileWithEdits`).
"use client";

import type React from "react";
import { Fragment } from "react";
import { KNOWLEDGE_BASE } from "@/lib/config/constants";
import { fill } from "@/lib/presentation/copy/fill";
import type { BusinessList, BusinessProfile } from "@/lib/site-profile/business/types";
import { FOUNDER_QUESTIONS, type FounderAnswers, type KnowledgeBase } from "@/lib/site-profile/knowledge/types";
import { SiteMark } from "@/ui/SiteMark";
import { QUESTION_COPY } from "../questions";
import { rewordBusinessJobAction, saveBusinessListAction, saveFounderAnswersAction } from "../business-actions";
import type { BusinessScreen, Line } from "../business-screen";
import { EditDialog, fromSetting, listChange, StagedList, TextField } from "../EditDialog";
import { CARD, CARD_BODY, CARD_FOOT, CARD_TITLE } from "../frame";
import { useLanding } from "../landing";
import type { SettingsModel } from "../model";
import {
  BUSINESS_ANSWER_FIELD,
  BUSINESS_ITEM_FIELD,
  BUSINESS_JOB_FIELD,
  BUSINESS_LIST_FIELD,
  BUSINESS_REMOVED_FIELD,
} from "../panel-state";
import { CategoryDialog, DomainDialog, WhereDialog } from "./MarketDialogs";
import { SettingLine } from "./SettingRow";
import type { BusinessWords, ListWords } from "../words";

/** A business list's dialog: its items, and Save writes what the customer left in one write. */
export function ListDialog(p: { list: BusinessList; label: string; items: readonly string[]; lead?: string | null; words: ListWords }): React.JSX.Element {
  const w = p.words;
  async function save(form: FormData): Promise<ReturnType<typeof fromSetting>> {
    const { added, removed } = listChange(form, BUSINESS_ITEM_FIELD, p.items);
    const out = new FormData();
    out.set(BUSINESS_LIST_FIELD, p.list);
    for (const item of added) out.append(BUSINESS_ITEM_FIELD, item);
    for (const item of removed) out.append(BUSINESS_REMOVED_FIELD, item);
    return fromSetting(await saveBusinessListAction(out), w);
  }
  return (
    <EditDialog label={p.label} lead={p.lead ?? w["settings.business.lead"]} testId={`business-dialog-${p.list}`} save={save} words={w}>
      <StagedList items={p.items} name={BUSINESS_ITEM_FIELD} addLabel={fill(w["settings.business.add.label"], { group: p.label })} words={w} />
    </EditDialog>
  );
}

function shortAddress(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.pathname === "/" ? parsed.host : parsed.pathname;
  } catch {
    return url;
  }
}

/** What buyers ask, as read from the pages: a list to read. */
function AsksDialog(p: { label: string; knowledge: KnowledgeBase; words: BusinessWords }): React.JSX.Element {
  const w = p.words;
  return (
    <EditDialog label={p.label} lead={w["settings.knowledge.lead"]} testId="business-dialog-asks" show words={w}>
      <ul className="list min-w-0 overflow-y-auto">
        {p.knowledge.questions.map((item) => (
          <li key={item.text} className="list-row flex min-w-0 flex-col items-start gap-1 px-0">
            <span className="min-w-0 wrap-anywhere">{item.text}</span>
            {item.source.kind === "founder" ? (
              <span className="badge badge-ghost badge-sm">{w["settings.knowledge.from-you"]}</span>
            ) : (
              <a className="link link-hover num min-w-0 break-all text-xs" href={item.source.url} target="_blank" rel="noreferrer">
                {shortAddress(item.source.url)}
              </a>
            )}
          </li>
        ))}
      </ul>
    </EditDialog>
  );
}

/** The five optional questions only the founder can answer. */
function ThingsDialog(p: { label: string; answers: FounderAnswers; words: BusinessWords }): React.JSX.Element {
  const w = p.words;
  return (
    <EditDialog
      label={p.label}
      lead={w["settings.knowledge.things.lead"]}
      testId="business-dialog-things"
      save={async (form) => fromSetting(await saveFounderAnswersAction(form), w)}
      words={w}
    >
      {FOUNDER_QUESTIONS.map((question) => (
        <label key={question} className="flex min-w-0 flex-col gap-1">
          <span className="min-w-0 text-sm text-base-content/70 wrap-anywhere">{w[QUESTION_COPY[question]]}</span>
          <input
            name={`${BUSINESS_ANSWER_FIELD}${question}`}
            className="input w-full min-w-0"
            maxLength={KNOWLEDGE_BASE.ANSWER_CHARS}
            defaultValue={p.answers[question] ?? ""}
          />
        </label>
      ))}
    </EditDialog>
  );
}

/** One group of the card: its head, then its lines. */
function Group(p: { title: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <section className="mt-2 flex min-w-0 flex-col">
      <h3 className="text-base font-bold">{p.title}</h3>
      <div className="flex min-w-0 flex-col">{p.children}</div>
    </section>
  );
}

export function BusinessPanel(p: {
  business: NonNullable<BusinessScreen["business"]>;
  hasLogo: boolean;
  category: string;
  overridden: boolean;
  place: string | null;
  locale: SettingsModel["locale"];
  alsoServes: number | undefined;
  /** The website's re-read, drawn on its own reads. */
  readAgain: React.ReactNode;
  /** What the lines' dialogs open on; `null` where the website's reading failed to load, whose lines are then not drawn. */
  stored: { profile: BusinessProfile; knowledge: KnowledgeBase; answers: FounderAnswers } | null;
  words: BusinessWords;
}): React.JSX.Element {
  const w = p.words;
  const { business, stored } = p;
  const { read } = business;
  useLanding();
  function action(line: Line): React.ReactNode {
    if (!line.change) return null;
    if (line.id === "category") return <CategoryDialog label={line.label} category={p.category} overridden={p.overridden} words={w} />;
    if (line.id === "place") return <WhereDialog label={line.label} place={p.place} locale={p.locale} unplaced={business.unplaced} alsoServes={p.alsoServes} words={w} />;
    if (stored === null) return null;
    switch (line.id) {
      case "products":
      case "audienceTerms":
      case "claims":
        return <ListDialog list={line.id} label={line.label} items={stored.profile.lists[line.id].map((item) => item.text)} words={w} />;
      case "asks":
        return <AsksDialog label={line.label} knowledge={stored.knowledge} words={w} />;
      case "things":
        return <ThingsDialog label={line.label} answers={stored.answers} words={w} />;
      default:
        return null;
    }
  }
  const row = (line: Line): React.JSX.Element => (
    <SettingLine key={line.id} label={line.label} value={line.value} testId={`business-${line.id}`} action={action(line)} />
  );

  return (
    <section className={CARD} data-testid="settings-business">
      <div className={CARD_BODY}>
        <h2 className={CARD_TITLE}>{w["settings.business.title"]}</h2>
        <div className="flex min-w-0 items-center gap-3" data-testid="business-domain">
          <SiteMark domain={business.domain} hasLogo={p.hasLogo} size={40} />
          <div className="min-w-0 grow">
            {business.name === null ? null : <p className="font-bold wrap-anywhere">{business.name}</p>}
            <p className="font-mono text-sm break-all text-base-content/70">{business.domain}</p>
          </div>
          <DomainDialog domain={business.domain} words={w} />
        </div>
        {read === null ? null : (
          <div className="flex min-w-0 items-start gap-3" data-testid="business-job">
            <p className={`min-w-0 grow wrap-anywhere ${read.job.kind === "empty" ? "text-sm text-base-content/70" : "text-base"}`}>{read.job.text}</p>
            <EditDialog
              label={w["settings.business.job"]}
              lead={w["settings.business.lead"]}
              testId="business-dialog-job"
              save={async (form) => fromSetting(await rewordBusinessJobAction(form), w)}
              words={w}
            >
              <TextField name={BUSINESS_JOB_FIELD} label={w["settings.business.job"]} value={stored?.profile.job?.text ?? ""} rows={3} />
            </EditDialog>
          </div>
        )}
        <Group title={w["settings.business.group.buyers"]}>
          {business.buyers.map((line) => (
            <Fragment key={line.id}>
              {row(line)}
              {line.id !== "place" || business.unplaced === null ? null : (
                <p className="pb-2 text-sm wrap-anywhere" data-testid="market-unplaced">
                  {business.unplaced}
                </p>
              )}
            </Fragment>
          ))}
        </Group>
        {business.standing === null ? null : (
          <p className="text-xs text-base-content/70 wrap-anywhere" data-testid="market-change-line">
            {business.standing}
          </p>
        )}
        {read === null ? null : (
          <>
            <Group title={w["settings.business.group.offer"]}>{read.offer.map(row)}</Group>
            <div className={CARD_FOOT}>
              <p className="text-xs text-base-content/70 wrap-anywhere" data-testid="business-read-line">
                {read.lastRead}
              </p>
              {p.readAgain}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
