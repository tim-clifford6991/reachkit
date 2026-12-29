// SPEC §4 *A changed market is measured now*: the website, the market and the country
// each change in a dialog through `../change-actions.ts`, the only writers of a declared answer. A changed one
// starts a pass at once, one change a week, and says so.
"use client";

import type React from "react";
import { useState } from "react";
import { PlaceField } from "@/app/_business/PlaceField";
import { AlsoServesNote } from "@/app/_business/WhatWeRead";
import { COUNTRIES, LANGUAGES, localeFromKey } from "@/lib/locale/locales";
import { fill } from "@/lib/presentation/copy/fill";
import { Held } from "../../../setup/Refused";
import type { BusinessScreen, Line } from "../business-screen";
import { saveDomainAction, saveMarketAction, saveWhereAction } from "../change-actions";
import { EditDialog, TextField, type DialogAnswer } from "../EditDialog";
import { CARD, CARD_BODY, CARD_FOOT, CARD_LEAD, CARD_TITLE } from "../frame";
import { useLanding } from "../landing";
import {
  MARKET_CATEGORY_FIELD,
  MARKET_DOMAIN_FIELD,
  MARKET_LOCALE_FIELD,
  MARKET_PLACE_FIELD,
  type MarketChangeState,
} from "../market-state";
import type { SettingsModel } from "../model";
import { SettingLine } from "./SettingRow";
import type { MarketWords } from "../words";

const LABEL = "text-sm font-semibold";
/** Words inside an empty field, dark enough to read. */
const INPUT = "input w-full min-w-0 placeholder:text-base-content/70 placeholder:opacity-100";

/** What a website or market save answered, as the dialog states it. */
async function answered(save: Promise<MarketChangeState>, unchanged: string, w: MarketWords): Promise<DialogAnswer> {
  const state = await save.catch(() => null);
  if (state?.answer === "refused") return { ok: false, line: state.lineKey === "setup.address.refused.held" ? <Held yours={w["settings.market.refused.held.yours"]} words={w} /> : w[state.lineKey] };
  if (state?.answer !== "saved") return { ok: false, line: w["settings.answer.refused"] };
  return { ok: true, said: state.said ?? (state.note === "cleared" ? w["settings.market.category.cleared"] : unchanged) };
}

/** The country and the place of *Where you sell*. A place belongs to its country, so a changed country takes it back to unread, never to nationwide. */
function WhereFields(p: { place: string | null; locale: SettingsModel["locale"]; unplaced: string | null; words: MarketWords }): React.JSX.Element {
  const w = p.words;
  const [locale, setLocale] = useState(p.locale.current);
  const [place, setPlace] = useState(p.place);
  return (
    <>
      <label className="flex min-w-0 flex-col gap-1">
        <span className={LABEL}>{w["settings.market.where.country"]}</span>
        <select
          name={MARKET_LOCALE_FIELD}
          className="select w-full min-w-0"
          value={locale}
          onChange={(event) => {
            setLocale(event.target.value);
            setPlace(event.target.value === p.locale.current ? p.place : null);
          }}
        >
          {p.locale.options.map((key) => {
            const pair = localeFromKey(key);
            return pair === null ? null : (
              <option key={key} value={key}>
                {fill(w["setup.locale.option"], { country: COUNTRIES[pair.country].location, language: LANGUAGES[pair.language].name })}
              </option>
            );
          })}
        </select>
      </label>
      <PlaceField
        value={place}
        onValue={setPlace}
        country={localeFromKey(locale)?.country ?? null}
        name={MARKET_PLACE_FIELD}
        labelClass={LABEL}
        inputClass={INPUT}
        testId="setting-place-field"
        words={w}
      />
      {p.unplaced === null || place !== p.place ? null : <p className={CARD_LEAD}>{p.unplaced}</p>}
    </>
  );
}

export function MarketPanel(p: {
  market: NonNullable<BusinessScreen["market"]>;
  domain: string;
  category: string;
  /** As the founder would write it; empty for nationwide or online, `null` for not read. */
  place: string | null;
  locale: SettingsModel["locale"];
  /** How many other markets the site declares, said in the *Where you sell* dialog. */
  alsoServes: number | undefined;
  /** The site's own market, not one the founder set: its dialog says it is read from the site. */
  overridden: boolean;
  words: MarketWords;
}): React.JSX.Element {
  const w = p.words;
  useLanding();
  function action(line: Line): React.ReactNode {
    switch (line.id) {
      case "domain":
        return (
          <EditDialog
            label={line.label}
            lead={w["settings.market.domain.starts-now"]}
            testId="setting-domain-dialog"
            save={(form) => answered(saveDomainAction(form), w["settings.market.domain.unchanged"], w)}
            words={w}
          >
            <div data-testid="edit-domain">
              <TextField name={MARKET_DOMAIN_FIELD} label={line.label} value={p.domain} />
            </div>
          </EditDialog>
        );
      case "category":
        return (
          <EditDialog
            label={line.label}
            lead={w["settings.market.category.starts-now"]}
            testId="setting-category-dialog"
            save={(form) => answered(saveMarketAction(form), w["settings.market.category.unchanged"], w)}
            words={w}
          >
            <TextField name={MARKET_CATEGORY_FIELD} label={line.label} value={p.category} />
            <p className={CARD_LEAD}>{w[p.overridden ? "settings.market.overridden" : "settings.market.consequence.market"]}</p>
          </EditDialog>
        );
      case "place":
        return (
          <EditDialog
            label={line.label}
            lead={w["settings.market.where.lead"]}
            testId="setting-place-dialog"
            save={(form) => answered(saveWhereAction(form), w["settings.market.place.unchanged"], w)}
            words={w}
          >
            <WhereFields place={p.place} locale={p.locale} unplaced={p.market.unplaced} words={w} />
            <AlsoServesNote n={p.alsoServes} words={w} />
            <p className={CARD_LEAD}>{w["settings.market.where.results"]}</p>
          </EditDialog>
        );
      default:
        return null;
    }
  }

  return (
    <section className={CARD} data-testid="settings-market">
      <div className={CARD_BODY}>
        <h2 className={CARD_TITLE}>{w["settings.market.title"]}</h2>
        <div className="flex min-w-0 flex-col">
          {p.market.lines.map((line) => (
            <SettingLine key={line.id} label={line.label} value={line.value} testId={`setting-${line.id}`} action={action(line)} />
          ))}
        </div>
        {p.market.unplaced === null ? null : (
          <p className="text-sm wrap-anywhere" data-testid="market-unplaced">
            {p.market.unplaced}
          </p>
        )}
        {p.market.checked === null ? null : (
          <p className="text-xs text-base-content/70 wrap-anywhere" data-testid="market-sets">
            {p.market.checked}
          </p>
        )}
        {p.market.standing === null ? null : (
          <p className="text-xs text-base-content/70 wrap-anywhere" data-testid="market-change-line">
            {p.market.standing}
          </p>
        )}
        <div className={CARD_FOOT}>
          <p className="text-xs text-base-content/70 wrap-anywhere" data-testid="market-next">
            {p.market.next}
          </p>
        </div>
      </div>
    </section>
  );
}
