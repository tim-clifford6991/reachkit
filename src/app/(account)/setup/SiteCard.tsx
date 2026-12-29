// SPEC §5 — Site's card: the address, where its buyers are and the place it serves. daisyUI in the route (DESIGN rule 1).
"use client";

import type React from "react";
import { useEffect, useId, useRef } from "react";
import { COUNTRIES, LANGUAGES, SUPPORTED_LOCALES, localeKey } from "@/lib/locale/locales";
import { fill } from "@/lib/presentation/copy/fill";
import { SiteMark } from "@/ui/SiteMark";
import { Refused } from "./Refused";
import type { SetupWords } from "./words";

const CARD = "card border border-base-300 bg-base-100 shadow-(--shadow-card)";
/** A field's own label, as board Setup1 draws it: the ink, not the quiet line under it. */
const LABEL = "text-sm font-semibold";
const NOTE = "text-(length:--t-sm) text-base-content/70";
const FIELD = "flex flex-col gap-1.5";
/** Words inside an empty field, dark enough to read. */
const SAMPLE = "placeholder:text-base-content/70 placeholder:opacity-100";
/** The country where nothing is read yet. */
const UNREAD = "";
/** A phone neither capitalises nor corrects an address. */
const TYPED_ADDRESS = { inputMode: "url", autoCapitalize: "none", autoCorrect: "off", spellCheck: false } as const;

export function SiteCard(p: {
  address: string;
  setAddress: (address: string) => void;
  /** The address stands as read until the founder asks to change it. */
  editing: boolean;
  onEdit: () => void;
  /** Whether the account holds a website already. */
  known: boolean;
  /** Why the address was refused, said under its field; `null` for none. */
  refusal: keyof SetupWords | null;
  /** Whether the profile read for this address kept the site's own logo. */
  hasLogo: boolean;
  /** The country and language, as `localeKey` spells it; empty where nothing is read yet. */
  locale: string;
  setLocale: (locale: string) => void;
  place: string;
  setPlace: (place: string) => void;
  /** Why the place was refused, said under its field; `null` for none. */
  placeRefusal: string | null;
  /** Whether the place is still to be read from the website: none is known, and the founder has not answered. */
  placeUnread: boolean;
  words: SetupWords;
}): React.JSX.Element {
  const w = p.words;
  const addressId = useId();
  const refusalId = useId();
  const localeId = useId();
  const placeId = useId();
  const placeRefusalId = useId();
  const field = useRef<HTMLInputElement>(null);
  const placeField = useRef<HTMLInputElement>(null);

  // On a phone the button is below the field, so a refusal brings the field back into view.
  useEffect(() => {
    if (p.refusal !== null) field.current?.focus();
    else if (p.placeRefusal !== null) placeField.current?.focus();
  }, [p.refusal, p.placeRefusal]);

  return (
    <section className={CARD} data-testid="setup-address">
      <div className="card-body gap-5 p-5">
        {p.editing ? (
          <>
            <div className={FIELD}>
              <label className={LABEL} htmlFor={addressId}>
                {w["setup.address.label"]}
              </label>
              <input
                ref={field}
                id={addressId}
                type="text"
                name="domain"
                {...TYPED_ADDRESS}
                className={`input num h-11 w-full ${SAMPLE} ${p.refusal === null ? "" : "input-error"}`}
                placeholder={w["setup.address.placeholder"]}
                value={p.address}
                aria-invalid={p.refusal !== null}
                aria-describedby={p.refusal === null ? undefined : refusalId}
                onChange={(event) => p.setAddress(event.target.value)}
              />
            </div>
            {p.refusal === null ? null : (
              <div id={refusalId} role="alert" className="alert alert-error alert-soft text-sm" data-testid="setup-address-refusal">
                <Refused line={p.refusal} words={w} />
              </div>
            )}
            {/* The address they paid with is not assumed to be the site, said where the field is; a refused one gets no pages. */}
            {p.known && p.refusal === null ? (
              <p className={NOTE} data-testid="setup-address-assurance">
                {w["setup.address.assurance"]}
              </p>
            ) : null}
          </>
        ) : (
          <div className={FIELD}>
            <p className={LABEL}>{w["setup.address.label"]}</p>
            <div className="flex min-h-13 min-w-0 items-center gap-3 rounded-field bg-base-200 py-1 pr-1 pl-3">
              <SiteMark domain={p.address} hasLogo={p.hasLogo} size={36} />
              <p className="num min-w-0 flex-1 text-(length:--t-body) wrap-anywhere" data-testid="setup-address-value">
                {p.address}
              </p>
              <button type="button" className="btn btn-ghost h-11 text-(length:--t-body) text-primary" onClick={p.onEdit}>
                {w["setup.address.change"]}
              </button>
            </div>
          </div>
        )}
        {/* The founder's answer wins over what was read; the list is the closed one every vendor read is made from. */}
        <div className={FIELD}>
          <label className={LABEL} htmlFor={localeId}>
            {w["setup.locale.label"]}
          </label>
          <select
            id={localeId}
            name="locale"
            className="select h-11 w-full"
            value={p.locale}
            data-testid="setup-locale"
            onChange={(event) => p.setLocale(event.target.value)}
          >
            {p.locale === UNREAD ? <option value={UNREAD}>{w["setup.locale.unread"]}</option> : null}
            {SUPPORTED_LOCALES.map((each) => (
              <option key={localeKey(each)} value={localeKey(each)}>
                {fill(w["setup.locale.option"], {
                  country: COUNTRIES[each.country].location,
                  language: LANGUAGES[each.language].name,
                })}
              </option>
            ))}
          </select>
          {p.locale === UNREAD ? null : <p className={NOTE} data-testid="setup-locale-note">{w["setup.locale.note"]}</p>}
        </div>
        {/* A place here is where every search, rival and AI question is then measured. */}
        <div className={FIELD}>
          <label className={LABEL} htmlFor={placeId}>
            {w["setup.place.label"]}
          </label>
          <input
            ref={placeField}
            id={placeId}
            name="place"
            type="text"
            className={`input h-11 w-full ${SAMPLE} ${p.placeRefusal === null ? "" : "input-error"}`}
            aria-invalid={p.placeRefusal !== null}
            aria-describedby={p.placeRefusal === null ? undefined : placeRefusalId}
            maxLength={80}
            placeholder={p.placeUnread ? w["setup.locale.unread"] : undefined}
            value={p.place}
            data-testid="setup-place"
            onChange={(event) => p.setPlace(event.target.value)}
          />
          {p.placeRefusal === null ? null : (
            <div id={placeRefusalId} role="alert" className="alert alert-error alert-soft text-sm" data-testid="setup-place-refusal">
              {p.placeRefusal}
            </div>
          )}
          <p className={NOTE}>{w["setup.place.note"]}</p>
        </div>
      </div>
    </section>
  );
}
