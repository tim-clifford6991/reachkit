// The names, each with its price this year and later, the customer's own idea, and what the whole of it costs before they go on to Stripe.
"use client";

import type React from "react";
import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BAR, BAR_INNER, BODY, PRIMARY, QUESTION_HEAD, QUIET, SETUP_ARMS } from "@/app/(account)/setup/frame";
import { fill } from "@/lib/presentation/copy/fill";
import type { NameChoice } from "@/lib/site-start";
import type { NameState } from "@/lib/site-start/example";
import { Surface } from "@/ui/layout";
import { checkName, continueToPayment } from "../actions";
import { WriteTo } from "../WriteTo";
import type { NameWords } from "./page";

const CARD = "card border border-base-300 bg-base-100 shadow-(--shadow-card)";
const CARD_BODY = "card-body gap-4 p-5";
const TITLE = "text-(length:--t-h3) font-semibold";
/** What holds the focus stops clear of the bar at the foot. */
const CLEAR = "scroll-mb-56";
const OWN = { type: "text", inputMode: "url", autoComplete: "off", autoCapitalize: "none", spellCheck: false } as const;

const money = (cents: number): string => `€${cents / 100}`;
const whole = (euros: number): string => money(euros * 100);

export function NameForm(p: { id: string; state: NameState; pagesCents: number; siteCents: number; endings: string; words: NameWords }): React.JSX.Element {
  const w = p.words, id = useId(), router = useRouter(), address = w["chrome.footer.contact.address"];
  const [names, setNames] = useState(p.state.names);
  const [pagesCents, setPages] = useState(p.pagesCents);
  const [found, setFound] = useState<readonly NameChoice[]>([]);
  // A first visit chooses nothing for them; back from Stripe or the mail, their own choice stands.
  const [chosen, setChosen] = useState(p.state.back === "free" ? p.state.chosen : null);
  const [own, setOwn] = useState<{ ok: boolean; line: string } | null>(null);
  const [refusal, setRefusal] = useState<{ line: string; account?: true } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [checking, startChecking] = useTransition();
  const [going, startGoing] = useTransition();
  const typed = useRef<HTMLInputElement>(null);
  const extra = found.filter(({ name }) => !names.some((each) => each.name === name));
  const choice = [...names, ...extra].find(({ name }) => name === chosen) ?? null;
  const busy = going || leaving;

  // The browser's Back from Stripe restores this page as it was left, mid-press.
  useEffect(() => {
    const shown = (event: PageTransitionEvent): void => {
      if (event.persisted) setLeaving(false);
    };
    window.addEventListener("pageshow", shown);
    return () => window.removeEventListener("pageshow", shown);
  }, []);

  const price = ({ first, later }: NameChoice): string => (first === later ? fill(w["site.name.price"], { price: whole(first) }) : fill(w["site.name.price.two"], { first: whole(first), later: whole(later) }));

  function check(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (checking) return;
    startChecking(async () => {
      const answer = await checkName(typed.current?.value ?? "").catch(() => "unread" as const);
      const free = typeof answer === "object" && "free" in answer ? answer.free : [];
      setFound(free);
      if (answer === "limit" || answer === "unread") setOwn({ ok: false, line: w[`site.name.${answer}`] });
      else if (answer === "letters") setOwn({ ok: false, line: w["site.name.own.letters"] });
      else if ("ending" in answer) setOwn({ ok: false, line: fill(w["site.name.own.ending"], { ending: answer.ending, endings: p.endings }) });
      else if ("no" in answer) setOwn({ ok: false, line: fill(w[`site.name.own.${answer.no}`], { name: answer.name }) });
      else {
        const above = free.every(({ name }) => names.some((each) => each.name === name));
        setOwn({ ok: true, line: free.length > 1 && !above ? w["site.name.list"] : fill(w[free.length === 1 ? "site.name.own.free" : "site.name.own.above"], { name: free[0]!.name }) });
        // The one they typed is the one they want.
        if (free.length === 1) setChosen(free[0]!.name);
      }
      if (free.length === 0) typed.current?.focus();
      else setRefusal(null);
    });
  }

  function go(): void {
    if (busy) return;
    if (choice === null) return setRefusal({ line: w["site.name.refused.none"] });
    setRefusal(null);
    startGoing(async () => {
      const went = await continueToPayment(p.id, choice, pagesCents).catch(() => ({ no: "checkout" }) as const);
      if ("url" in went) {
        setLeaving(true);
        window.location.assign(went.url);
      } else if ("price" in went) {
        const { price: now } = went, dearer = (list: readonly NameChoice[]) => list.map((each) => (each.name === now.name ? now : each));
        setNames(dearer);
        setFound(dearer);
        setRefusal({ line: fill(w["site.name.refused.price"], { name: now.name, first: whole(now.first), later: whole(now.later) }) });
      } else if ("pages" in went) {
        setPages(went.pages);
        setRefusal({ line: fill(w["site.name.refused.pages"], { price: money(went.pages) }) });
      } else if (went.no === "taken" || went.no === "dear") {
        const left = (list: readonly NameChoice[]) => list.filter((each) => each.name !== choice.name);
        setNames(left);
        setFound(left);
        setChosen(null);
        setRefusal({ line: fill(w[went.no === "taken" ? "site.name.refused.taken" : "site.name.own.dear"], { name: choice.name }) });
      } else if (went.no === "ended" || went.no === "paid") router.refresh();
      else if (went.no === "closed") setRefusal({ line: fill(w["site.name.refused.closed"], { address }) });
      else if (went.no === "account") setRefusal({ line: w["site.name.refused.account"], account: true });
      else setRefusal({ line: w[({ none: "site.name.refused.none", unread: "site.name.unread", checkout: "offer.checkout.refused", limit: "offer.checkout.refused.limit" } as const)[went.no]] });
    });
  }

  const rows = (list: readonly NameChoice[], label: string): React.JSX.Element => (
    <div className="flex min-w-0 flex-col gap-2" role="radiogroup" aria-label={label}>
      {list.map((each) => (
          <label key={each.name} className={`flex min-h-11 min-w-0 cursor-pointer items-center gap-3 rounded-field border px-4 py-3 ${CLEAR} ${chosen === each.name ? "border-primary bg-primary/5" : "border-base-300"}`}>
            <input
              type="radio"
              name={`${id}-name`}
              value={each.name}
              checked={chosen === each.name}
              onChange={() => {
                setChosen(each.name);
                setRefusal(null);
              }}
              className={`radio radio-primary radio-sm shrink-0 ${CLEAR}`}
            />
            <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
              <span className="min-w-0 font-semibold wrap-anywhere">{each.name}</span>
              <span className="text-sm">{price(each)}</span>
            </span>
          </label>
      ))}
    </div>
  );

  const said = p.state.said === null ? (names.length === 0 ? w["site.name.none"] : null) : w[`site.name.${p.state.said}`];
  const back = p.state.back === null || p.state.chosen === null ? null : fill(w[p.state.back === "free" ? "site.back.unpaid" : "site.back.taken"], { name: p.state.chosen });
  const today = choice === null ? null : fill(w["site.name.today"], { total: money(pagesCents + p.siteCents + choice.first * 100) });

  return (
    <>
      <Surface arms={SETUP_ARMS}>
        <main className={BODY} data-testid="website-name">
          <div className={QUESTION_HEAD}>
            <h1 className="text-(length:--h1) leading-tight tracking-[-0.03em] text-balance">{w["site.name.title"]}</h1>
            <p className="text-base-content/80">{w["site.name.line"]}</p>
          </div>
          {back === null ? null : <p role="status" className={`alert alert-soft text-sm wrap-anywhere ${p.state.back === "free" ? "alert-info" : "alert-warning"}`}>{back}</p>}
          <section className={CARD}>
            <div className={CARD_BODY}>
              <h2 className={TITLE}>{w["site.name.list"]}</h2>
              {said === null ? null : <p className="text-sm">{said}</p>}
              {names.length === 0 ? null : rows(names, w["site.name.list"])}
              <form noValidate onSubmit={check} className="flex min-w-0 flex-col gap-1.5 border-t border-base-300 pt-4">
                <label className="text-sm font-semibold" htmlFor={`${id}-own`}>{w["site.name.own"]}</label>
                <span className="flex min-w-0 flex-wrap gap-2">
                  <input ref={typed} id={`${id}-own`} {...OWN} maxLength={200} placeholder={w["site.name.own.placeholder"]} className={`input h-11 min-w-0 flex-1 basis-48 ${CLEAR} ${own?.ok === false ? "input-error" : ""}`} aria-invalid={own?.ok === false} aria-describedby={`${id}-own-said`} />
                  <button type="submit" className="btn btn-soft btn-primary h-11" disabled={checking} aria-busy={checking}>
                    {checking ? <span className="loading loading-spinner loading-sm" aria-hidden /> : null}
                    {w["site.name.own.action"]}
                  </button>
                </span>
                <p id={`${id}-own-said`} role="status" className={`text-sm wrap-anywhere ${own?.ok === false ? "text-error" : ""}`}>{own?.line}</p>
              </form>
              {extra.length === 0 ? null : rows(extra, w["site.name.own"])}
              <p className={QUIET}>{w["site.name.price.note"]}</p>
            </div>
          </section>
          {choice === null ? null : (
            <section className={CARD} data-testid="website-name-price">
              <div className={`${CARD_BODY} gap-2`}>
                <h2 className={`${TITLE} wrap-anywhere`}>{choice.name}</h2>
                <p>
                  <strong>{today}</strong>
                </p>
                <p className="text-sm">{fill(w["site.name.today.parts"], { price: money(pagesCents), sitePrice: money(p.siteCents), first: whole(choice.first) })}</p>
                <p className="text-sm">{fill(w["site.name.then"], { monthly: money(pagesCents + p.siteCents), later: whole(choice.later) })}</p>
                <p className={QUIET}>{w["site.name.spelling"]}</p>
                <p className={QUIET}>{w["site.name.held"]}</p>
              </div>
            </section>
          )}
          <p className={QUIET}>
            <strong>{w["site.name.unsure"]}</strong> <WriteTo line={w["site.name.unsure.line"]} address={address} />
          </p>
        </main>
      </Surface>
      <footer className={BAR}>
        <div className={`${BAR_INNER} flex-wrap`}>
          {refusal === null ? null : (
            <p role="alert" className="flex w-full flex-wrap gap-x-2 text-sm text-error wrap-anywhere">
              <span>{refusal.line}</span>
              {refusal.account === true ? <Link href="/signin" className="link">{w["site.back.paid.action"]}</Link> : null}
            </p>
          )}
          {/* Always here, so the first choice is announced too. */}
          <p aria-live="polite" className="flex min-w-0 flex-1 basis-40 flex-col text-sm">
            {choice === null ? null : (
              <>
                <span className="truncate font-semibold">{choice.name}</span>
                <span>{today}</span>
              </>
            )}
          </p>
          <button type="button" className={`${PRIMARY} max-sm:w-full`} onClick={go} disabled={busy} aria-busy={busy} data-testid="website-name-onwards">
            {busy ? <span className="loading loading-spinner loading-sm" aria-hidden /> : null}
            {w["site.name.action"]}
          </button>
        </div>
      </footer>
    </>
  );
}
