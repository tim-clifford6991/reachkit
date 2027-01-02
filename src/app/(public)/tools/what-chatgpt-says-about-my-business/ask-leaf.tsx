// The tool's form, its answer and the website it hands on, which share one press. Every word is handed in, so the registry stays out of the public bundle.
"use client";

import type React from "react";
import { createContext, use, useActionState, useEffect, useId, useRef } from "react";
import { ArrowRight } from "lucide-react";
import { PageForm } from "../../_landing/PageForm";
import { ToStart } from "../_check/ToStart";

const FIELDS = ["business", "town", "website"] as const;
type Field = (typeof FIELDS)[number];

export interface AnswerLines {
  readonly heading: string;
  readonly lead: string;
  readonly asked: string;
  readonly text: string;
  readonly sources: string | null;
  readonly dated: string;
}

export interface Asked {
  readonly typed?: Readonly<Record<Field, string>>;
  readonly wrong?: { readonly field: Field; readonly line: string };
  /** The website typed, as one domain: all that goes on to the free page. */
  readonly site?: string;
  /** Why there is no answer. */
  readonly refused?: string;
  readonly answer?: AnswerLines;
}

const Press = createContext<{ said: Asked; run: (form: FormData) => void; busy: boolean }>({ said: {}, run: () => undefined, busy: false });

export function Ask(p: { action: (said: Asked, form: FormData) => Promise<Asked>; initial: Asked; children: React.ReactNode }): React.JSX.Element {
  const [said, run, busy] = useActionState(p.action, p.initial);
  return <Press value={{ said, run, busy }}>{p.children}</Press>;
}

const KIND = {
  business: { autoComplete: "organization", required: true, maxLength: 60 },
  town: { autoComplete: "address-level2", required: true, maxLength: 60 },
  website: { autoComplete: "url", inputMode: "url", autoCapitalize: "none", spellCheck: false, maxLength: 300 },
} as const;

export function AskForm(p: { words: Readonly<Record<Field, { label: string; placeholder: string }>>; submit: string; busy: string; children: React.ReactNode }): React.JSX.Element {
  const { said, run, busy } = use(Press);
  const id = useId();
  return (
    <form action={run} className="card bg-base-100 card-body min-w-0 gap-2.5 shadow-(--shadow-card)" data-testid="tool-form">
      {FIELDS.map((name) => {
        const wrong = said.wrong?.field === name ? said.wrong.line : undefined;
        return (
          <div key={name} className="flex min-w-0 flex-col gap-1">
            <label htmlFor={`${id}-${name}`} className="text-sm font-semibold">
              {p.words[name].label}
            </label>
            {/* Drawn fresh for each answer, so what was typed stays in the field. */}
            <input
              key={said.typed?.[name]}
              id={`${id}-${name}`}
              name={name}
              type="text"
              {...KIND[name]}
              defaultValue={said.typed?.[name]}
              placeholder={p.words[name].placeholder}
              className={`input w-full min-w-0 ${wrong === undefined ? "" : "input-error"}`}
              aria-invalid={wrong === undefined ? undefined : true}
              aria-describedby={wrong === undefined ? undefined : `${id}-wrong`}
            />
            {wrong === undefined ? null : (
              <p id={`${id}-wrong`} role="alert" className="text-error text-sm">
                {wrong}
              </p>
            )}
          </div>
        );
      })}
      <button type="submit" className="btn btn-primary self-start active:scale-[.98]" disabled={busy} aria-busy={busy || undefined}>
        {p.submit}
        {busy ? <span className="loading loading-spinner loading-xs" aria-hidden /> : <ArrowRight size={20} strokeWidth={1.75} aria-hidden />}
      </button>
      {/* Always drawn, so a screen reader hears it change. */}
      <p role="status" className="text-sm empty:-mt-2.5">{busy ? p.busy : null}</p>
      {p.children}
    </form>
  );
}

/** The answer as it was given, as plain text. */
export function AnswerCard(p: { lines: AnswerLines; tag?: React.ReactNode }): React.JSX.Element {
  const { lines } = p;
  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="says-result">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="min-w-0 wrap-anywhere">{lines.heading}</h2>
        {p.tag}
      </div>
      <p className="wrap-anywhere">{lines.lead}</p>
      <div className="card bg-base-100 shadow-(--shadow-card)">
        <div className="card-body gap-3">
          <p className="text-base-content/70 text-sm wrap-anywhere">{lines.asked}</p>
          <blockquote className="border-primary/30 border-s-4 ps-4 wrap-anywhere whitespace-pre-line" data-example>{lines.text}</blockquote>
          {lines.sources === null ? null : <p className="text-base-content/70 text-sm wrap-anywhere">{lines.sources}</p>}
          <p className="text-base-content/70 text-sm">{lines.dated}</p>
        </div>
      </div>
    </div>
  );
}

/** The example until there is an answer, or a line that says why there is none. The reader and the keyboard are moved to either. */
export function Answered(p: { free: string; children: React.ReactNode }): React.JSX.Element {
  const { said } = use(Press);
  const place = useRef<HTMLDivElement>(null);
  const shown = said.answer !== undefined || said.refused !== undefined;
  useEffect(() => {
    if (shown) place.current?.focus();
  }, [said, shown]);
  return (
    <div ref={place} tabIndex={-1} className="scroll-mt-24 outline-none">
      {said.answer !== undefined ? <AnswerCard lines={said.answer} /> : said.refused !== undefined ? <p role="alert" className="alert alert-warning" data-testid="tool-problem"><ToStart line={said.refused} free={p.free} /></p> : p.children}
    </div>
  );
}

/** The closing's field, with the website just typed in it. */
export function NextField(p: { words: React.ComponentProps<typeof PageForm>["words"]; tool: string }): React.JSX.Element {
  const { said } = use(Press);
  return <PageForm key={said.site} words={p.words} tool={p.tool} value={said.site} />;
}
