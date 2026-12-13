// SPEC §4 *A changed market is measured now*: the website, the market and the country
// each change in a dialog through `../change-actions.ts`, the only writers of a declared answer. A changed market
// starts a pass at once and says so; a website change lands at the weekly pass, dated before the Save.
"use client";

import type React from "react";
import { useState, useTransition } from "react";
import { RefreshCw } from "lucide-react";
import { say } from "@/app/_toast/say";
import { AlsoServesNote } from "@/app/_business/WhatWeRead";
import { COUNTRIES, LANGUAGES, localeFromKey } from "@/lib/locale/locales";
import { fill } from "@/lib/presentation/copy/fill";
import { formatShortDay } from "../../_shell/format";
import type { BusinessScreen, Line } from "../business-screen";
import { remeasureNowAction, saveCategoryAction, saveDomainAction, saveLocaleAction } from "../change-actions";
import { EditDialog, TextField, type DialogAnswer } from "../EditDialog";
import { CARD, CARD_BODY, CARD_FOOT, CARD_LEAD, CARD_TITLE, SOFT } from "../frame";
import {
  MARKET_CATEGORY_FIELD,
  MARKET_DOMAIN_FIELD,
  MARKET_LOCALE_FIELD,
  MARKET_REMEASURE_INITIAL,
  type MarketChangeState,
  type MarketRemeasureState,
} from "../market-state";
import type { SettingsModel } from "../model";
import { SettingLine } from "./SettingRow";
import { useWritable } from "../../_shell/writable";
import type { MarketWords } from "../words";

const REFUSED = (w: MarketWords): DialogAnswer => ({ ok: false, line: w["settings.answer.refused"] });

/** What a website or market save answered, as the dialog states it. */
function answered(state: MarketChangeState, timeZone: string, w: MarketWords): DialogAnswer {
  if (state.answer === "refused") return { ok: false, line: w[state.lineKey] };
  if (state.answer !== "saved") return REFUSED(w);
  if (state.remeasure !== undefined) {
    return { ok: true, said: state.remeasure.started ? w["settings.market.remeasuring"] : state.remeasure.line };
  }
  if (state.note !== undefined) {
    return { ok: true, said: w[state.note === "unchanged" ? "settings.market.category.unchanged" : "settings.market.category.cleared"] };
  }
  return { ok: true, said: fill(w["settings.market.effectiveOn"], { date: formatShortDay(new Date(state.effectiveOn), timeZone) }) };
}

/** The market, then the country and language: a refusal of either keeps the dialog open; a changed country speaks
 *  for itself, else the market's own answer is the one said. */
async function saveMarket(form: FormData, timeZone: string, w: MarketWords): Promise<DialogAnswer> {
  const market = answered(await saveCategoryAction(form).catch(() => ({ answer: "idle" }) as const), timeZone, w);
  if (!market.ok) return market;
  const state = await saveLocaleAction(form).catch(() => null);
  if (state === null || state.answer === "idle") return REFUSED(w);
  if (state.answer === "refused") return { ok: false, line: w["settings.locale.refused"] };
  if (state.answer === "unchanged") return market;
  return { ok: true, said: state.remeasure.started ? w["settings.market.remeasuring"] : market.said ?? state.remeasure.line };
}

/** *Check My Market Now*: the same pass and bound as a changed market; a refusal says why beside the button. */
function CheckNow(p: { next: string; words: MarketWords }): React.JSX.Element {
  const w = p.words;
  const [answer, setAnswer] = useState<MarketRemeasureState>(MARKET_REMEASURE_INITIAL);
  const [measuring, start] = useTransition();
  const writable = useWritable();
  function press(): void {
    start(async () => {
      const next = await remeasureNowAction().catch((): MarketRemeasureState => ({ answer: "refused", line: w["settings.answer.could-not-ask"] }));
      if (next.answer === "started") {
        setAnswer(MARKET_REMEASURE_INITIAL);
        say(w["settings.market.remeasure.started"], "ok");
      } else setAnswer(next);
    });
  }
  return (
    <div className={CARD_FOOT} data-testid="market-remeasure">
      <p className="text-xs text-base-content/70 wrap-anywhere" data-testid="market-next">
        {p.next}
      </p>
      {writable ? (
        <button type="button" className={SOFT} disabled={measuring} onClick={press} data-testid="market-remeasure-press">
          {measuring ? <span className="loading loading-spinner loading-xs" aria-hidden /> : <RefreshCw size={16} strokeWidth={1.75} aria-hidden />}
          {w["settings.market.remeasure.action"]}
        </button>
      ) : null}
      {answer.answer === "refused" ? (
        <p className="w-full text-sm text-error wrap-anywhere" role="alert" data-testid="market-remeasure-line">
          {answer.line}
        </p>
      ) : null}
    </div>
  );
}

export function MarketPanel(p: {
  market: NonNullable<BusinessScreen["market"]>;
  domain: string;
  category: string;
  locale: SettingsModel["locale"];
  /** How many other markets the site declares, said in the Your market dialog. */
  alsoServes: number | undefined;
  /** The site's own market, not one the founder set: its dialog says it is read from the site. */
  overridden: boolean;
  timeZone: string;
  words: MarketWords;
}): React.JSX.Element {
  const w = p.words;
  function action(line: Line): React.ReactNode {
    switch (line.id) {
      case "domain":
        return (
          <EditDialog
            label={line.label}
            lead={p.market.domainLead}
            testId="setting-domain-dialog"
            save={async (form) => answered(await saveDomainAction(form).catch(() => ({ answer: "idle" }) as const), p.timeZone, w)}
            words={w}
          >
            <div data-testid="edit-domain">
              <TextField name={MARKET_DOMAIN_FIELD} label={line.label} value={p.domain} />
            </div>
          </EditDialog>
        );
      case "category":
        // Where your buyers are is this dialog's second field; each save keeps its own answer.
        return (
          <EditDialog
            label={line.label}
            lead={w["settings.market.category.starts-now"]}
            testId="setting-category-dialog"
            save={(form) => saveMarket(form, p.timeZone, w)}
            words={w}
          >
            <TextField name={MARKET_CATEGORY_FIELD} label={line.label} value={p.category} />
            <p className={CARD_LEAD}>{w[p.overridden ? "settings.market.overridden" : "settings.market.consequence.market"]}</p>
            <label className="flex min-w-0 flex-col gap-1">
              <span className="text-sm font-semibold">{w["setup.locale.label"]}</span>
              <select name={MARKET_LOCALE_FIELD} className="select w-full min-w-0" defaultValue={p.locale.current}>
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
            <p className={CARD_LEAD}>{w["settings.locale.note"]}</p>
            <AlsoServesNote n={p.alsoServes} words={w} />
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
        <CheckNow next={p.market.next} words={w} />
      </div>
    </section>
  );
}
