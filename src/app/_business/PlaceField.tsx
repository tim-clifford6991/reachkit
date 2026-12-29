// SPEC §6 — "City or area you serve": towns of the chosen country are listed while typing (`/api/places`), and any other words still stand as typed.
"use client";

import type React from "react";
import { useEffect, useId, useRef, useState } from "react";
import { fill, type Words } from "@/lib/presentation/copy/fill";
import type { Country } from "@/lib/locale/locales";

type PlaceWords = Words<"setup.place.label" | "setup.locale.unread" | "settings.market.place.none" | "setup.place.finding" | "setup.place.found" | "setup.place.unlisted">;

/** Letters typed close together are one question. */
const PAUSE_MS = 120;
const LETTERS = 2;
/** The browser's own suggestions would cover the list. */
const OWN_LIST = { autoComplete: "off" } as const;

/** `null` where the country's list could not be read. */
async function townsLike(country: Country, typed: string, signal?: AbortSignal): Promise<string[] | null> {
  const response = await fetch(`/api/places?${new URLSearchParams({ country, q: typed })}`, { signal });
  if (!response.ok) throw new Error(`GET /api/places: ${response.status}`);
  return ((await response.json()) as { towns: string[] | null }).towns;
}

export function PlaceField(p: {
  /** The answer: a place as typed or picked, `""` for nationwide or online, `null` for none, which is read from the website. */
  value: string | null;
  onValue: (value: string | null) => void;
  /** Whose towns are listed; `null` lists none. */
  country: Country | null;
  /** The form field the answer is posted under; an answer of none posts nothing. */
  name?: string;
  labelClass: string;
  inputClass: string;
  /** Why the answer was refused, said under the field. */
  refusal?: string | null;
  testId: string;
  words: PlaceWords;
}): React.JSX.Element {
  const w = p.words;
  const { country, value } = p;
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [answer, setAnswer] = useState<{ country: Country; to: string; towns: readonly string[] | null } | null>(null);
  const nationwide = w["settings.market.place.none"];
  const refused = p.refusal != null;

  const typed = (value ?? "").trim();
  const asks = open && country !== null && typed.length >= LETTERS;
  // The last answer stays listed until the next one is here, in its own country only.
  const heard = asks && answer?.country === country ? answer : null;
  const towns = heard?.towns ?? [];
  const finding = asks && heard === null;
  const unlisted = heard?.to === typed && heard.towns?.length === 0;
  const options = [nationwide, ...towns];

  useEffect(() => {
    if (refused) field.current?.focus();
  }, [refused]);

  useEffect(() => {
    if (!asks || country === null) return;
    const gone = new AbortController();
    const wait = setTimeout(() => {
      void townsLike(country, typed, gone.signal)
        // No list is no refusal: what was typed can still be saved.
        .catch(() => null)
        .then((found) => {
          if (gone.signal.aborted) return;
          setAnswer({ country, to: typed, towns: found });
          setActive(-1);
        });
    }, PAUSE_MS);
    return () => {
      clearTimeout(wait);
      gone.abort();
    };
  }, [asks, country, typed]);

  useEffect(() => {
    if (open && active >= 0) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, active, id]);

  // Closed by the click itself, never by leaving the field: the list is in the page's flow, so closing it first would move the button being pressed.
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent): void => {
      if (box.current?.contains(event.target as Node) !== true) setOpen(false);
    };
    document.addEventListener("click", outside);
    return () => document.removeEventListener("click", outside);
  }, [open]);

  function close(): void {
    setOpen(false);
    setActive(-1);
  }
  function pick(index: number): void {
    p.onValue(index === 0 ? "" : (options[index] ?? null));
    close();
  }
  function type(entry: string): void {
    // "Nationwide or online" is never a town: rubbing it out takes the answer back, and what is typed after it stands alone.
    const text = value === "" && entry.startsWith(nationwide) ? entry.slice(nationwide.length).trimStart() : entry;
    // One letter is typed over it, never what is left of it: "N" begins "New York".
    const none = text.trim() === "" || (value === "" && text.length > 1 && nationwide.startsWith(text));
    p.onValue(none ? null : text.trim().toLowerCase() === nationwide.toLowerCase() ? "" : text);
    setOpen(true);
    setActive(-1);
  }
  function key(event: React.KeyboardEvent): void {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive(open ? (Math.max(active, step === 1 ? -1 : 0) + step + options.length) % options.length : 0);
    } else if (event.key === "Enter" && open && active >= 0) {
      event.preventDefault();
      pick(active);
    } else if (event.key === "Escape" && open) {
      // The dialog around it stays open.
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "Tab") close();
  }

  return (
    <div ref={box} className="flex min-w-0 flex-col gap-1">
      <label className={p.labelClass} htmlFor={id}>
        {w["setup.place.label"]}
      </label>
      {p.name === undefined || value === null ? null : <input type="hidden" name={p.name} value={value} />}
      <input
        ref={field}
        id={id}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
        aria-invalid={refused}
        aria-describedby={refused ? `${id}-refused` : undefined}
        {...OWN_LIST}
        maxLength={80}
        className={`${p.inputClass} ${refused ? "input-error" : ""}`}
        placeholder={w["setup.locale.unread"]}
        value={value === "" ? nationwide : (value ?? "")}
        data-testid={p.testId}
        onFocus={(event) => {
          event.target.select();
          // The country's list is made ready before the first letters.
          if (country !== null) void townsLike(country, "").catch(() => undefined);
        }}
        onClick={() => setOpen(true)}
        onChange={(event) => type(event.target.value)}
        onKeyDown={key}
      />
      <ul
        id={`${id}-list`}
        role="listbox"
        aria-label={w["setup.place.label"]}
        hidden={!open}
        className={`menu w-full min-w-0 flex-nowrap rounded-field border border-base-300 p-1 ${open ? "" : "hidden"}`}
      >
        {options.map((option, index) => (
          // The field keeps the focus, so the keys go on working.
          // The margin keeps the marked one clear of setup's bottom bar.
          <li key={option} className="scroll-mb-24" id={`${id}-${index}`} role="option" aria-selected={index === active} onMouseDown={(event) => event.preventDefault()} onClick={() => pick(index)}>
            {/* Not `menu-active`: it paints with a colour the theme does not declare. */}
            <span className={`flex min-h-11 items-center wrap-anywhere ${index === active ? "bg-primary text-primary-content" : ""}`}>{option}</span>
          </li>
        ))}
      </ul>
      <p role="status" className={finding || unlisted ? "flex items-center gap-2 text-sm text-base-content/70" : "sr-only"}>
        {finding ? <span className="loading loading-spinner loading-xs" aria-hidden /> : null}
        {finding ? w["setup.place.finding"] : unlisted ? w["setup.place.unlisted"] : towns.length > 0 ? fill(w["setup.place.found"], { n: String(towns.length) }) : null}
      </p>
      {refused ? (
        <div id={`${id}-refused`} role="alert" className="alert alert-error alert-soft text-sm" data-testid={`${p.testId}-refusal`}>
          {p.refusal}
        </div>
      ) : null}
    </div>
  );
}
