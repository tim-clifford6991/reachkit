// The registry's own fields, in its own order of need. What is refused, by us or by the registry, is said under its field with everything typed still in it.
"use client";

import type React from "react";
import { useEffect, useId, useState, useTransition, type FormEvent } from "react";
import { WriteTo } from "@/app/(public)/website-setup/WriteTo";
import { NAME_ORDER } from "@/lib/config/constants";
import { fill } from "@/lib/presentation/copy/fill";
import type { OwnerField, OwnerTyped } from "@/lib/site-start/registrant";
import { Surface } from "@/ui/layout";
import { BODY, FOOT, PRIMARY, QUESTION, QUESTION_HEAD, QUIET, SETUP_ARMS } from "../frame";
import type { OwnerWords } from "../words";
import { saveOwnerAction, type OwnerRefusal } from "./actions";

const TEXT = "text";
type Ask = { readonly label: keyof OwnerWords; readonly why?: keyof OwnerWords; readonly fills: string; readonly type?: "tel" };
const ASKS: Readonly<Record<OwnerField, Ask>> = {
  firstName: { label: "setup.owner.first", why: "setup.owner.refused.first", fills: "given-name" },
  lastName: { label: "setup.owner.last", why: "setup.owner.refused.last", fills: "family-name" },
  companyName: { label: "setup.owner.company", fills: "organization" },
  address1: { label: "setup.owner.street", why: "setup.owner.refused.street", fills: "address-line1" },
  address2: { label: "setup.owner.extra", fills: "address-line2" },
  zip: { label: "setup.owner.postcode", why: "setup.owner.refused.postcode", fills: "postal-code" },
  city: { label: "setup.owner.town", why: "setup.owner.refused.town", fills: "address-level2" },
  state: { label: "setup.owner.state", why: "setup.owner.refused.state", fills: "address-level1" },
  country: { label: "setup.owner.country", why: "setup.owner.refused.country", fills: "country" },
  phone: { label: "setup.owner.phone", why: "setup.owner.refused.phone", fills: "tel", type: "tel" },
};
/** Each row's fields, side by side where there is room. */
const ROWS: readonly (readonly OwnerField[])[] = [["firstName", "lastName"], ["companyName"], ["address1"], ["address2"], ["zip", "city"], ["state", "country"], ["phone"]];
const FIELDS = ROWS.flat();
const isField = (field: string | null): field is OwnerField => FIELDS.some((each) => each === field);

const FORM_ID = "setup-owner";
/** The country before one is chosen. */
const NONE = "";
const LINK = /\[([^\]]+)\]\((https:[^)]+)\)/;

/** A sentence whose `[words](address)` are links, opened beside the form so nothing typed is lost. */
function Linked({ line }: { line: string }): React.JSX.Element {
  // Every match leaves three parts: what stands before it, its words and its address.
  const parts = line.split(new RegExp(LINK, "g"));
  return (
    <>
      {parts.map((part, at) =>
        at % 3 === 2 ? null : at % 3 === 1 ? <a key={at} className="link link-primary" href={parts[at + 1]} target="_blank" rel="noreferrer">{part}</a> : part
      )}
    </>
  );
}

export function OwnerForm(p: {
  name: string;
  email: string;
  given: OwnerTyped;
  /** The detail the registry did not take when we ordered, in its own word for it. */
  refusedByRegistry: string | null;
  countries: readonly { readonly code: string; readonly name: string }[];
  words: OwnerWords;
}): React.JSX.Element {
  const w = p.words, id = useId(), { refusedByRegistry } = p;
  const [country, setCountry] = useState(p.given.country ?? NONE);
  const [refusal, setRefusal] = useState<OwnerRefusal | "registry" | null>(refusedByRegistry === null ? null : "registry");
  const [saving, startSaving] = useTransition();
  const ofRegistry = refusal === "registry", fields = ofRegistry ? (isField(refusedByRegistry) ? [refusedByRegistry] : []) : typeof refusal === "object" && refusal !== null ? refusal.fields : [];
  const first = fields[0];

  // The first one to put right is where they type next, on arrival and after each press.
  useEffect(() => {
    if (first !== undefined) document.getElementById(`${id}-${first}`)?.focus();
  }, [first, refusal, id]);

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    setRefusal(null);
    startSaving(async () => {
      const because = await saveOwnerAction(form).catch((error: unknown) => {
        // A saved answer leaves by Next's own redirect, which is thrown.
        if (typeof error === "object" && error !== null && "digest" in error) throw error;
        return "could-not-ask" as const;
      });
      setRefusal(because ?? null);
    });
  }

  const field = (name: OwnerField): React.JSX.Element => {
    const { label, why, fills, type = TEXT } = ASKS[name], wrong = fields.includes(name), key = `${id}-${name}`;
    const named = p.countries.find(({ code }) => code === country)?.name ?? "";
    const said = ofRegistry ? w["setup.owner.refused.registry"] : why === undefined ? "" : fill(w[why], { country: named });
    const shared = { id: key, name, autoComplete: fills, "aria-invalid": wrong, "aria-describedby": wrong ? `${key}-refused` : undefined };
    return (
      <div key={name} className="flex min-w-0 flex-col gap-1.5">
        <label className="text-sm font-semibold" htmlFor={key}>{w[label]}</label>
        {name === "country" ? (
          <select {...shared} className={`select h-11 w-full ${wrong ? "select-error" : ""}`} value={country} onChange={(event) => setCountry(event.target.value)}>
            {country === NONE ? <option value={NONE}>{w["setup.business.locale.empty"]}</option> : null}
            {p.countries.map((each) => <option key={each.code} value={each.code}>{each.name}</option>)}
          </select>
        ) : (
          <input {...shared} type={type} inputMode={type} defaultValue={p.given[name] ?? ""} maxLength={NAME_ORDER.ownerChars} className={`input h-11 w-full ${wrong ? "input-error" : ""}`} />
        )}
        {wrong ? <div id={`${key}-refused`} role="alert" className="alert alert-error alert-soft text-sm" data-testid={`setup-owner-refused-${name}`}>{said}</div> : null}
      </div>
    );
  };

  const unnamed = ofRegistry && fields.length === 0 && refusedByRegistry !== "email" ? w["setup.owner.refused.unknown"] : null;
  const whole = typeof refusal === "string" && refusal !== "registry" ? w[`setup.refused.${refusal}`] : unnamed;
  return (
    <>
      <Surface arms={SETUP_ARMS}>
        <main className={BODY} data-testid="setup-owner">
          <form id={FORM_ID} noValidate className={QUESTION} onSubmit={submit}>
            <div className={QUESTION_HEAD}>
              <h1 className="text-(length:--h1) leading-tight tracking-[-0.03em] text-balance">{w["setup.owner.title"]}</h1>
              <p className="text-base-content/80 wrap-anywhere">{fill(w["setup.owner.line"], { name: p.name })}</p>
            </div>
            <section className="card border border-base-300 bg-base-100 shadow-(--shadow-card)">
              <div className="card-body gap-5 p-5">
                {ROWS.map((row) => <div key={row[0]} className={`grid min-w-0 grid-cols-1 gap-5 ${row.length === 1 ? "" : "sm:grid-cols-2"}`}>{row.map(field)}</div>)}
                <p className="text-sm wrap-anywhere">{fill(w["setup.owner.email"], { email: p.email })}</p>
                {/* The one detail with no field: it is the account's. */}
                {ofRegistry && refusedByRegistry === "email" ? <div role="alert" className="alert alert-error alert-soft text-sm" data-testid="setup-owner-refused-email">{w["setup.owner.refused.email"]}</div> : null}
                <p className={QUIET}>{w["setup.owner.private"]}</p>
                <p className={QUIET}>{w["setup.owner.public"]}</p>
              </div>
            </section>
          </form>
          <p className={QUIET}>
            <strong>{w["setup.business.help"]}</strong> <WriteTo line={w["setup.business.help.line"]} address={w["chrome.footer.contact.address"]} />
          </p>
        </main>
      </Surface>
      {/* Not pinned: what the press agrees to is read on the way to it. */}
      <footer className={FOOT}>
        <div className="mx-auto flex w-full max-w-[calc(var(--w-read)+2rem)] min-w-0 flex-col gap-3 px-4 py-5">
          {whole === null ? null : <div role="alert" className="alert alert-error alert-soft text-sm" data-testid="setup-owner-refused">{whole}</div>}
          <p className="font-semibold wrap-anywhere">{fill(w["setup.owner.check"], { name: p.name })}</p>
          <p className="text-sm"><Linked line={w["setup.owner.terms"]} /></p>
          <button type="submit" form={FORM_ID} className={`${PRIMARY} max-sm:w-full sm:self-end`} disabled={saving} aria-busy={saving} data-testid="setup-owner-save">
            {saving ? <span className="loading loading-spinner loading-sm" aria-hidden /> : null}
            {w["setup.owner.action"]}
          </button>
        </div>
      </footer>
    </>
  );
}
