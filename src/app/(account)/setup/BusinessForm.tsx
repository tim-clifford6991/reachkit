// SPEC §5 — setup for a business with no website: what its homepage cannot stand without. What is refused is said under
// its own field, with everything typed still in it.
"use client";

import type React from "react";
import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import { Check, Plus } from "lucide-react";
import { KindField } from "@/app/_business/KindField";
import { LocaleOptions } from "@/app/_business/LocaleOptions";
import { PlaceField } from "@/app/_business/PlaceField";
import { WriteTo } from "@/app/(public)/website-setup/WriteTo";
import { KNOWLEDGE_BASE, OWN_FACTS } from "@/lib/config/constants";
import { SUPPORTED_LOCALES, localeFromKey, localeKey } from "@/lib/locale/locales";
import { Surface } from "@/ui/layout";
import { saveBusinessSetupAction, type BusinessRefusal } from "./business-actions";
import { BAR, BAR_INNER, BODY, PRIMARY, QUESTION, QUESTION_HEAD, SETUP_ARMS } from "./frame";
import type { BusinessSetupWords } from "./words";

const LINE = {
  name: "setup.business.refused.name",
  kind: "setup.business.refused.kind",
  locale: "setup.business.refused.locale",
  place: "settings.market.place.refused",
  offers: "setup.business.refused.offers",
  reach: "setup.business.refused.reach",
  no_access: "setup.refused.no-access",
  not_saved: "setup.refused.could-not-ask",
} as const satisfies Record<BusinessRefusal, keyof BusinessSetupWords>;

const FORM_ID = "setup-business";
/** What holds the focus stops clear of the bar at the foot. */
const CLEAR = "[&_:is(input,select,textarea,button)]:scroll-mb-24";
const FIELD = "flex min-w-0 flex-col gap-1.5";
const LABEL = "text-sm font-semibold";
/** The country before one is chosen. */
const NONE = "";
const INPUT = "input h-11 w-full";
const NOTE = "text-(length:--t-sm) text-base-content/70";
const PHONE = { type: "tel", autoComplete: "tel", inputMode: "tel" } as const;
const STREET = { type: "text", autoComplete: "street-address" } as const;

/** `known`: the name, the country and the town were given before the payment, and are not asked again. */
export function BusinessForm({ known, words: w }: { known: boolean; words: BusinessSetupWords }): React.JSX.Element {
  const id = useId();
  const [locale, setLocale] = useState(NONE);
  const [place, setPlace] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<BusinessRefusal | null>(null);
  const [lines, setLines] = useState(1);
  const offers = useRef<HTMLDivElement>(null);
  const [saving, startSaving] = useTransition();
  const refused = (field: BusinessRefusal) => ({ "aria-invalid": refusal === field, "aria-describedby": refusal === field ? `${id}-refused` : undefined });
  const why = (of: BusinessRefusal): React.JSX.Element | null =>
    refusal !== of ? null : <div id={`${id}-refused`} role="alert" className="alert alert-error alert-soft text-sm" data-testid={`setup-business-refused-${of}`}>{w[LINE[of]]}</div>;

  // A line just added is the next thing typed.
  useEffect(() => {
    if (lines > 1) offers.current?.querySelector<HTMLInputElement>("input:last-of-type")?.focus();
  }, [lines]);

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
      if (because === "name" || because === "locale" || because === "offers" || because === "reach") document.getElementById(`${id}-${because}`)?.focus();
    });
  }

  return (
    <>
      <Surface arms={SETUP_ARMS}>
        <main className={BODY} data-testid="setup-business">
          <form id={FORM_ID} noValidate className={`${QUESTION} ${CLEAR}`} onSubmit={submit}>
            <p className="flex items-start gap-2 text-sm font-semibold text-success">
              <Check aria-hidden size={18} strokeWidth={1.75} className="mt-0.5 shrink-0" />
              {w["setup.business.paid"]}
            </p>
            <div className={QUESTION_HEAD}>
              <h1 className="text-(length:--h1) leading-tight tracking-[-0.03em] wrap-anywhere">{w["setup.business.title"]}</h1>
              <p className="text-base-content/80">{w["setup.business.line"]}</p>
            </div>
            <section className="card border border-base-300 bg-base-100 shadow-(--shadow-card)">
              <div className="card-body gap-5 p-5">
                {known ? null : (
                    <div className={FIELD}>
                      <label className={LABEL} htmlFor={`${id}-name`}>{w["setup.business.name"]}</label>
                      <input id={`${id}-name`} name="name" type="text" maxLength={OWN_FACTS.NAME_CHARS} className={`${INPUT} ${refusal === "name" ? "input-error" : ""}`} {...refused("name")} />
                      {why("name")}
                    </div>
                )}
                <KindField labelClass={LABEL} words={w} {...refused("kind")}>{why("kind")}</KindField>
                {known ? null : (
                  <>
                    <div className={FIELD}>
                      <label className={LABEL} htmlFor={`${id}-locale`}>{w["setup.locale.label"]}</label>
                      <select id={`${id}-locale`} name="locale" className={`select h-11 w-full ${refusal === "locale" ? "select-error" : ""}`} value={locale} onChange={(event) => setLocale(event.target.value)} {...refused("locale")}>
                        {locale === NONE ? <option value={NONE}>{w["setup.business.locale.empty"]}</option> : null}
                        <LocaleOptions keys={SUPPORTED_LOCALES.map(localeKey)} words={w} />
                      </select>
                      {locale === NONE ? null : <p className={NOTE}>{w["setup.locale.note"]}</p>}
                      {why("locale")}
                    </div>
                    <div className={FIELD}>
                      <PlaceField value={place} onValue={setPlace} name="place" country={localeFromKey(locale)?.country ?? null} labelClass={LABEL} inputClass={INPUT} refusal={refusal === "place" ? w[LINE.place] : null} testId="setup-place" words={w} />
                      <p className={NOTE}>{w[locale === NONE ? "setup.business.place.no-country" : "setup.place.note"]}</p>
                    </div>
                  </>
                )}
                <div ref={offers} role="group" aria-labelledby={`${id}-offers-label`} className={FIELD}>
                  <label id={`${id}-offers-label`} className={LABEL} htmlFor={`${id}-offers`}>{w["setup.business.offers"]}</label>
                  {Array.from({ length: lines }, (_, line) => (
                    <input key={line} id={line === 0 ? `${id}-offers` : undefined} name="offer" type="text" aria-label={line === 0 ? undefined : w["setup.business.offers"]} maxLength={OWN_FACTS.LINE_CHARS} className={`${INPUT} ${refusal === "offers" ? "input-error" : ""}`} {...(line === 0 ? refused("offers") : {})} />
                  ))}
                  <p className={NOTE}>{w["setup.business.offers.note"]}</p>
                  {why("offers")}
                  {lines >= OWN_FACTS.OFFERS ? null : (
                    <button type="button" className="btn btn-soft btn-primary min-h-11 self-start" onClick={() => setLines(lines + 1)}>
                      <Plus size={16} strokeWidth={1.75} aria-hidden />
                      {w["setup.business.offers.add"]}
                    </button>
                  )}
                </div>
                <div className={FIELD}>
                  <label className={LABEL} htmlFor={`${id}-reach`}>{w["setup.business.phone"]}</label>
                  <input id={`${id}-reach`} name="phone" {...PHONE} maxLength={OWN_FACTS.PHONE_CHARS} className={`${INPUT} ${refusal === "reach" ? "input-error" : ""}`} {...refused("reach")} />
                  {why("reach")}
                </div>
                <div className={FIELD}>
                  <label className={LABEL} htmlFor={`${id}-address`}>{w["setup.business.address"]}</label>
                  <input id={`${id}-address`} name="address" {...STREET} maxLength={OWN_FACTS.LINE_CHARS} className={INPUT} />
                  <p className={NOTE}>{w["setup.business.reach.note"]}</p>
                </div>
                <div className={FIELD}>
                  <label className={LABEL} htmlFor={`${id}-hours`}>{w["setup.business.hours"]}</label>
                  <textarea id={`${id}-hours`} name="hours" rows={3} maxLength={KNOWLEDGE_BASE.ANSWER_CHARS} className="textarea w-full" aria-describedby={`${id}-hours-hint`} />
                  <p id={`${id}-hours-hint`} className={NOTE}>{w["business.reach.hours.hint"]}</p>
                </div>
              </div>
            </section>
          </form>
          {why("no_access")}
          {why("not_saved")}
          <p className={NOTE}>
            <strong>{w["setup.business.help"]}</strong> <WriteTo line={w["setup.business.help.line"]} address={w["chrome.footer.contact.address"]} />
          </p>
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
    </>
  );
}
