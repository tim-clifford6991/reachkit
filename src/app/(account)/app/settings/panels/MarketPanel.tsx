// SPEC §4 *Settings has three tabs*: the market the business is checked in, each answer changed in its own dialog. The
// customer's corrections choose the next pass's searches and write the pages (`profileWithEdits`).
"use client";

import type React from "react";
import { Fragment } from "react";
import { fill } from "@/lib/presentation/copy/fill";
import type { BusinessList } from "@/lib/site-profile/business/types";
import { DESTINATION_HREF } from "../../_shell/destinations";
import { saveBusinessListAction } from "../business-actions";
import type { BusinessScreen, Line } from "../business-screen";
import { EditDialog, fromSetting, listChange, StagedList } from "../EditDialog";
import { CARD, CARD_BODY, CARD_LEAD, CARD_TITLE } from "../frame";
import { useLanding } from "../landing";
import { Linked } from "../Linked";
import type { SettingsModel } from "../model";
import { BUSINESS_ITEM_FIELD, BUSINESS_LIST_FIELD, BUSINESS_REMOVED_FIELD } from "../panel-state";
import { CategoryDialog, DomainDialog, WhereDialog } from "./MarketDialogs";
import { SettingLine } from "./SettingRow";
import type { BusinessWords, ListWords } from "../words";

/** The business list this card edits. */
const SERVES: BusinessList = "audienceTerms";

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

export function MarketPanel(p: {
  business: NonNullable<BusinessScreen["business"]>;
  category: string;
  overridden: boolean;
  place: string | null;
  locale: SettingsModel["locale"];
  /** Who you serve, which its dialog opens on; `null` where the website's reading failed to load. */
  serves: readonly string[] | null;
  /** Whether the website is the homepage we keep: its name is not changed here, and nothing was read from it. */
  ours: boolean;
  /** The Google connection's line; absent where it is closed. */
  google?: React.ReactNode;
  words: BusinessWords;
}): React.JSX.Element {
  const w = p.words;
  const { business } = p;
  useLanding();
  function action(line: Line): React.ReactNode {
    if (line.id === "category") return <CategoryDialog label={line.label} category={p.category} overridden={p.overridden} ours={p.ours} words={w} />;
    if (line.id === "place") return <WhereDialog label={line.label} place={p.place} locale={p.locale} unplaced={business.unplaced} words={w} />;
    return p.serves === null ? null : <ListDialog list={SERVES} label={line.label} items={p.serves} words={w} />;
  }

  return (
    <section className={CARD} data-testid="settings-market">
      <div className={CARD_BODY}>
        <h2 className={CARD_TITLE}>{w["settings.tab.market"]}</h2>
        <p className={CARD_LEAD}>
          <Linked sentence={w["settings.market.business-link"]} word={w["shell.nav.business"]} href={DESTINATION_HREF.business} />
        </p>
        <div className="flex min-w-0 flex-col">
          {business.domain === "" ? null : (
            <SettingLine label={w["settings.market.domain"]} value={{ kind: "address", text: business.domain }} testId="business-domain" action={p.ours ? null : <DomainDialog domain={business.domain} words={w} />} />
          )}
          {p.google}
          {business.lines.map((line) => (
            <Fragment key={line.id}>
              <SettingLine label={line.label} value={line.value} testId={`business-${line.id}`} action={action(line)} />
              {line.id !== "place" || business.unplaced === null ? null : (
                <p className="pb-2 text-sm wrap-anywhere" data-testid="market-unplaced">
                  {business.unplaced}
                </p>
              )}
            </Fragment>
          ))}
        </div>
        {business.standing === null ? null : (
          <p className="text-xs text-base-content/70 wrap-anywhere" data-testid="market-change-line">
            {business.standing}
          </p>
        )}
      </div>
    </section>
  );
}
