// SPEC §5 — setup for a business with no website: one screen, no step bar and no address asked. What is refused is said under
// its own field, with everything typed still in it.
"use client";

import type React from "react";
import { useId, useState, useTransition, type FormEvent } from "react";
import { PlaceField } from "@/app/_business/PlaceField";
import { OWN_FACTS } from "@/lib/config/constants";
import { COUNTRIES, LANGUAGES, SUPPORTED_LOCALES, localeFromKey, localeKey } from "@/lib/locale/locales";
import type { HOMEPAGE_KINDS } from "@/lib/market/homepage";
import { fill } from "@/lib/presentation/copy/fill";
import { Surface } from "@/ui/layout";
import { saveBusinessSetupAction, type BusinessRefusal } from "./business-actions";
import { BAR, BAR_INNER, BODY, FRAME, PRIMARY, QUESTION, QUESTION_HEAD, SETUP_ARMS } from "./frame";
import { SetupHeader } from "./SetupHeader";
import type { BusinessSetupWords } from "./words";

const KINDS = [
  ["local-service", "setup.business.kind.service"],
  ["shop", "setup.business.kind.shop"],
  ["hospitality", "setup.business.kind.hospitality"],
  ["professional-services", "setup.business.kind.professional"],
] as const satisfies readonly (readonly [(typeof HOMEPAGE_KINDS)[number], keyof BusinessSetupWords])[];

const LINE = {
  name: "setup.business.refused.name",
  kind: "setup.business.refused.kind",
  locale: "setup.business.refused.locale",
  place: "settings.market.place.refused",
  no_access: "setup.refused.no-access",
  not_saved: "setup.refused.could-not-ask",
} as const satisfies Record<BusinessRefusal, keyof BusinessSetupWords>;

const FORM_ID = "setup-business";
const FIELD = "flex min-w-0 flex-col gap-1.5";
const LABEL = "text-sm font-semibold";
/** The country before one is chosen. */
const NONE = "";
const INPUT = "input h-11 w-full";
const NOTE = "text-(length:--t-sm) text-base-content/70";

export function BusinessForm({ words: w }: { words: BusinessSetupWords }): React.JSX.Element {
  const id = useId();
  const [locale, setLocale] = useState(NONE);
  const [place, setPlace] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<BusinessRefusal | null>(null);
  const [saving, startSaving] = useTransition();
  const refused = (field: BusinessRefusal) => ({ "aria-invalid": refusal === field, "aria-describedby": refusal === field ? `${id}-refused` : undefined });
  const why = (of: BusinessRefusal): React.JSX.Element | null =>
    refusal !== of ? null : <div id={`${id}-refused`} role="alert" className="alert alert-error alert-soft text-sm" data-testid={`setup-business-refused-${of}`}>{w[LINE[of]]}</div>;

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    form.set("timezone", Intl.DateTimeFormat().resolvedOptions().timeZone);
    setRefusal(null);
    startSaving(async () => {
      const because = await saveBusinessSetupAction(form).catch((error: unknown) => {
        // A saved answer leaves by Next's own redirect, which is thrown.
        if (typeof error === "object" && error !== null && "digest" in error) throw error;
        return "not_saved" as const;
      });
      setRefusal(because ?? null);
      if (because === "name" || because === "locale") document.getElementById(`${id}-${because}`)?.focus();
    });
  }

  return (
    <div className={FRAME}>
      <SetupHeader words={w} />
      <Surface arms={SETUP_ARMS}>
        <main className={BODY} data-testid="setup-business">
          <form id={FORM_ID} noValidate className={QUESTION} onSubmit={submit}>
            <div className={QUESTION_HEAD}>
              <h1 className="text-(length:--h1) leading-tight tracking-[-0.03em] wrap-anywhere">{w["setup.business.title"]}</h1>
              <p className="text-base-content/80">{w["setup.business.line"]}</p>
            </div>
            <section className="card border border-base-300 bg-base-100 shadow-(--shadow-card)">
              <div className="card-body gap-5 p-5">
                <div className={FIELD}>
                  <label className={LABEL} htmlFor={`${id}-name`}>{w["setup.business.name"]}</label>
                  <input id={`${id}-name`} name="name" type="text" maxLength={OWN_FACTS.NAME_CHARS} className={`${INPUT} ${refusal === "name" ? "input-error" : ""}`} {...refused("name")} />
                  {why("name")}
                </div>
                <fieldset className={FIELD} {...refused("kind")}>
                  <legend className={`${LABEL} mb-1.5`}>{w["setup.business.kind"]}</legend>
                  {KINDS.map(([kind, label]) => (
                    <label key={kind} className="flex min-h-11 min-w-0 items-center gap-3">
                      <input type="radio" name="kind" value={kind} className="radio radio-primary shrink-0" />
                      <span className="min-w-0 wrap-anywhere">{w[label]}</span>
                    </label>
                  ))}
                  {why("kind")}
                </fieldset>
                <div className={FIELD}>
                  <label className={LABEL} htmlFor={`${id}-locale`}>{w["setup.locale.label"]}</label>
                  <select id={`${id}-locale`} name="locale" className={`select h-11 w-full ${refusal === "locale" ? "select-error" : ""}`} value={locale} onChange={(event) => setLocale(event.target.value)} {...refused("locale")}>
                    {locale === NONE ? <option value={NONE}>{w["setup.business.locale.empty"]}</option> : null}
                    {SUPPORTED_LOCALES.map((each) => (
                      <option key={localeKey(each)} value={localeKey(each)}>
                        {fill(w["setup.locale.option"], { country: COUNTRIES[each.country].location, language: LANGUAGES[each.language].name })}
                      </option>
                    ))}
                  </select>
                  {locale === NONE ? null : <p className={NOTE}>{w["setup.locale.note"]}</p>}
                  {why("locale")}
                </div>
                <div className={FIELD}>
                  <PlaceField value={place} onValue={setPlace} name="place" country={localeFromKey(locale)?.country ?? null} labelClass={LABEL} inputClass={INPUT} refusal={refusal === "place" ? w[LINE.place] : null} testId="setup-place" words={w} />
                  <p className={NOTE}>{w[locale === NONE ? "setup.business.place.no-country" : "setup.place.note"]}</p>
                </div>
              </div>
            </section>
          </form>
          {why("no_access")}
          {why("not_saved")}
        </main>
      </Surface>
      <footer className={BAR}>
        <div className={BAR_INNER}>
          <button type="submit" form={FORM_ID} className={`${PRIMARY} ms-auto`} disabled={saving} aria-busy={saving} data-testid="setup-onwards">
            {saving ? <span className="loading loading-spinner loading-sm" aria-hidden /> : null}
            {w["setup.continue"]}
          </button>
        </div>
      </footer>
    </div>
  );
}
