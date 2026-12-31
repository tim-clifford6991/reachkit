// SPEC §4 *A changed market is measured now*: the website, the market and where the business sells each change in a dialog of the
// business card, through `../change-actions.ts`, the only writers of a declared answer. A changed one starts a pass at once and says so.
"use client";

import type React from "react";
import { useState } from "react";
import { PlaceField } from "@/app/_business/PlaceField";
import { AlsoServesNote } from "@/app/_business/WhatWeRead";
import { COUNTRIES, LANGUAGES, localeFromKey, localeKey, measuredPair, type Country } from "@/lib/locale/locales";
import { Held } from "../../../setup/Refused";
import { saveDomainAction, saveMarketAction, saveWhereAction } from "../change-actions";
import { EditDialog, TextField, type DialogAnswer } from "../EditDialog";
import { CARD_LEAD } from "../frame";
import {
  MARKET_CATEGORY_FIELD,
  MARKET_DOMAIN_FIELD,
  MARKET_LOCALE_FIELD,
  MARKET_PLACE_FIELD,
  type MarketChangeState,
} from "../market-state";
import type { SettingsModel } from "../model";
import type { BusinessWords } from "../words";

const LABEL = "text-sm font-semibold";
/** Words inside an empty field, dark enough to read. */
const INPUT = "input w-full min-w-0 placeholder:text-base-content/70 placeholder:opacity-100";

/** What a website or market save answered, as the dialog states it. */
async function answered(save: Promise<MarketChangeState>, unchanged: string, w: BusinessWords): Promise<DialogAnswer> {
  const state = await save.catch(() => null);
  if (state?.answer === "refused") return { ok: false, line: state.lineKey === "setup.address.refused.held" ? <Held yours={w["settings.market.refused.held.yours"]} words={w} /> : w[state.lineKey] };
  if (state?.answer !== "saved") return { ok: false, line: w["settings.answer.refused"] };
  return { ok: true, said: state.said ?? (state.note === "cleared" ? w["settings.market.category.cleared"] : unchanged) };
}

/** The country, the language of the pages and the place of *Where you sell*, saved as one pair. A place belongs to its country, so a changed
 *  country takes it back to unread, never to nationwide; the language stays where the new country offers it. */
function WhereFields(p: { place: string | null; locale: SettingsModel["locale"]; unplaced: string | null; words: BusinessWords }): React.JSX.Element {
  const w = p.words;
  const [locale, setLocale] = useState(p.locale.current);
  const [place, setPlace] = useState(p.place);
  const pairs = p.locale.options.flatMap((key) => localeFromKey(key) ?? []);
  const chosen = localeFromKey(locale), held = localeFromKey(p.locale.current)?.country;
  return (
    <>
      <input type="hidden" name={MARKET_LOCALE_FIELD} value={locale} />
      <label className="flex min-w-0 flex-col gap-1">
        <span className={LABEL}>{w["settings.market.where.country"]}</span>
        <select
          className="select w-full min-w-0"
          value={chosen?.country}
          onChange={(event) => {
            const country = event.target.value as Country;
            setLocale(country === held ? p.locale.current : localeKey(measuredPair(country, chosen?.language)));
            setPlace(country === held ? p.place : null);
          }}
        >
          {[...new Set(pairs.map((pair) => pair.country))].map((country) => (
            <option key={country} value={country}>
              {COUNTRIES[country].location}
            </option>
          ))}
        </select>
      </label>
      <label className="flex min-w-0 flex-col gap-1">
        <span className={LABEL}>{w["settings.market.where.pages"]}</span>
        <select className="select w-full min-w-0" value={locale} onChange={(event) => setLocale(event.target.value)}>
          {pairs.filter((pair) => pair.country === chosen?.country).map((pair) => (
            <option key={pair.language} value={localeKey(pair)}>
              {LANGUAGES[pair.language].name}
            </option>
          ))}
        </select>
      </label>
      <PlaceField
        value={place}
        onValue={setPlace}
        country={chosen?.country ?? null}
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

export function DomainDialog(p: { domain: string; words: BusinessWords }): React.JSX.Element {
  const w = p.words;
  const label = w["settings.market.domain"];
  return (
    <EditDialog
      label={label}
      lead={w["settings.market.domain.starts-now"]}
      testId="setting-domain-dialog"
      save={(form) => answered(saveDomainAction(form), w["settings.market.domain.unchanged"], w)}
      words={w}
    >
      <div data-testid="edit-domain">
        <TextField name={MARKET_DOMAIN_FIELD} label={label} value={p.domain} />
      </div>
    </EditDialog>
  );
}

/** `overridden`: the founder set this market; else its dialog says it is read from the site. */
export function CategoryDialog(p: { label: string; category: string; overridden: boolean; words: BusinessWords }): React.JSX.Element {
  const w = p.words;
  return (
    <EditDialog
      label={p.label}
      lead={w["settings.market.category.starts-now"]}
      testId="setting-category-dialog"
      save={(form) => answered(saveMarketAction(form), w["settings.market.category.unchanged"], w)}
      words={w}
    >
      <TextField name={MARKET_CATEGORY_FIELD} label={p.label} value={p.category} />
      <p className={CARD_LEAD}>{w[p.overridden ? "settings.market.overridden" : "settings.market.consequence.market"]}</p>
    </EditDialog>
  );
}

export function WhereDialog(p: {
  label: string;
  /** As the founder would write it; empty for nationwide or online, `null` for not read. */
  place: string | null;
  locale: SettingsModel["locale"];
  unplaced: string | null;
  /** How many other markets the site declares. */
  alsoServes: number | undefined;
  words: BusinessWords;
}): React.JSX.Element {
  const w = p.words;
  return (
    <EditDialog
      label={p.label}
      lead={w["settings.market.where.lead"]}
      testId="setting-place-dialog"
      save={(form) => answered(saveWhereAction(form), w["settings.market.place.unchanged"], w)}
      words={w}
    >
      <WhereFields place={p.place} locale={p.locale} unplaced={p.unplaced} words={w} />
      <AlsoServesNote n={p.alsoServes} words={w} />
      <p className={CARD_LEAD}>{w["settings.market.where.results"]}</p>
    </EditDialog>
  );
}
