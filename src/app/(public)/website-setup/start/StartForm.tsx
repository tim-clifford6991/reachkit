// The four questions, in setup's own fields, so setup has them already. What is refused is said under its field, with everything typed still in it.
"use client";

import type React from "react";
import { useId, useState, useTransition, type FormEvent } from "react";
import { BAR, BAR_INNER, BODY, PRIMARY, QUESTION, QUESTION_HEAD, QUIET, SETUP_ARMS } from "@/app/(account)/setup/frame";
import { LocaleOptions } from "@/app/_business/LocaleOptions";
import { PlaceField } from "@/app/_business/PlaceField";
import { OWN_FACTS, SITE_START } from "@/lib/config/constants";
import { SUPPORTED_LOCALES, localeFromKey, localeKey } from "@/lib/locale/locales";
import { fill } from "@/lib/presentation/copy/fill";
import { Surface } from "@/ui/layout";
import { startWebsite, type StartRefusal } from "../actions";
import { WriteTo } from "../WriteTo";
import type { StartWords } from "./page";

const LINE = {
  email: "site.start.refused.email",
  name: "setup.business.refused.name",
  locale: "setup.business.refused.locale",
  place: "settings.market.place.refused",
  limit: "site.start.refused.limit",
  saved: "site.start.refused.saved",
} as const satisfies Record<StartRefusal, keyof StartWords>;

const FORM_ID = "website-start";
const FIELD = "flex min-w-0 flex-col gap-1.5";
const LABEL = "text-sm font-semibold";
/** The country before one is chosen. */
const NONE = "";
const INPUT = "input h-11 w-full";
const EMAIL = { type: "email", autoComplete: "email", inputMode: "email" } as const;

export function StartForm({ words: w }: { words: StartWords }): React.JSX.Element {
  const id = useId(), address = w["chrome.footer.contact.address"];
  const [locale, setLocale] = useState(NONE);
  const [place, setPlace] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<StartRefusal | null>(null);
  const [saving, startSaving] = useTransition();
  const refused = (field: StartRefusal) => ({ "aria-invalid": refusal === field, "aria-describedby": refusal === field ? `${id}-refused` : undefined });
  const why = (of: StartRefusal): React.JSX.Element | null =>
    refusal !== of ? null : <div id={`${id}-refused`} role="alert" className="alert alert-error alert-soft text-sm" data-testid={`website-start-refused-${of}`}>{w[LINE[of]]}</div>;

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    setRefusal(null);
    startSaving(async () => {
      const because = await startWebsite(form).catch((error: unknown) => {
        // A start that was saved leaves by Next's own redirect, which is thrown.
        if (typeof error === "object" && error !== null && "digest" in error) throw error;
        return "saved" as const;
      });
      setRefusal(because ?? null);
      if (because === "email" || because === "name" || because === "locale") document.getElementById(`${id}-${because}`)?.focus();
    });
  }

  return (
    <>
      <Surface arms={SETUP_ARMS}>
        <main className={BODY} data-testid="website-start">
          <form id={FORM_ID} noValidate className={QUESTION} onSubmit={submit}>
            <div className={QUESTION_HEAD}>
              <h1 className="text-(length:--h1) leading-tight tracking-[-0.03em] text-balance">{w["site.start.title"]}</h1>
              <p className="text-base-content/80">{w["site.start.line"]}</p>
            </div>
            <section className="card border border-base-300 bg-base-100 shadow-(--shadow-card)">
              <div className="card-body gap-5 p-5">
                <div className={FIELD}>
                  <label className={LABEL} htmlFor={`${id}-email`}>{w["site.start.email"]}</label>
                  <input id={`${id}-email`} name="email" {...EMAIL} maxLength={320} className={`${INPUT} ${refusal === "email" ? "input-error" : ""}`} {...refused("email")} />
                  <p className={QUIET}>{fill(w["site.start.email.note"], { mails: String(SITE_START.mails) })}</p>
                  {why("email")}
                </div>
                <div className={FIELD}>
                  <label className={LABEL} htmlFor={`${id}-name`}>{w["setup.business.name"]}</label>
                  <input id={`${id}-name`} name="name" type="text" maxLength={OWN_FACTS.NAME_CHARS} className={`${INPUT} ${refusal === "name" ? "input-error" : ""}`} {...refused("name")} />
                  {why("name")}
                </div>
                <div className={FIELD}>
                  <label className={LABEL} htmlFor={`${id}-locale`}>{w["setup.locale.label"]}</label>
                  <select id={`${id}-locale`} name="locale" className={`select h-11 w-full ${refusal === "locale" ? "select-error" : ""}`} value={locale} onChange={(event) => setLocale(event.target.value)} {...refused("locale")}>
                    {locale === NONE ? <option value={NONE}>{w["setup.business.locale.empty"]}</option> : null}
                    <LocaleOptions keys={SUPPORTED_LOCALES.map(localeKey)} words={w} />
                  </select>
                  <p className={QUIET}><WriteTo line={w["site.start.locale.note"]} address={address} /></p>
                  {why("locale")}
                </div>
                <div className={FIELD}>
                  <PlaceField value={place} onValue={setPlace} name="place" country={localeFromKey(locale)?.country ?? null} labelClass={LABEL} inputClass={INPUT} refusal={refusal === "place" ? w[LINE.place] : null} testId="website-start-place" words={w} />
                  <p className={QUIET}>{w[locale === NONE ? "setup.business.place.no-country" : "setup.place.note"]}</p>
                </div>
              </div>
            </section>
          </form>
          <p className={QUIET}><WriteTo line={w["site.help.line"]} address={address} /></p>
        </main>
      </Surface>
      <footer className={BAR}>
        <div className={`${BAR_INNER} flex-wrap`}>
          {refusal === "limit" || refusal === "saved" ? <p role="alert" className="w-full text-sm text-error" data-testid={`website-start-refused-${refusal}`}>{w[LINE[refusal]]}</p> : null}
          <p className={QUIET}>{w["site.start.free"]}</p>
          <button type="submit" form={FORM_ID} className={PRIMARY} disabled={saving} aria-busy={saving} data-testid="website-start-onwards">
            {saving ? <span className="loading loading-spinner loading-sm" aria-hidden /> : null}
            {w["site.start.action"]}
          </button>
        </div>
      </footer>
    </>
  );
}
