// docs/SPEC.md §5 Three saved steps — setup, as three saved
// steps: Site, Check, Connect. Each step saves as it is left so a reload
// resumes; finishing reaches the app at once.
//
// This file is the whole of the wizard and holds no rule of its own:
//
//   which step is on screen   the URL (`?step=`, held by `nuqs` —
//                             `docs/DESIGN.md`'s library list). A reload, a
//                             browser Back and a shared address all resume
//                             on it; `model.openAt` is where a founder who
//                             closed the tab comes back to.
//   what a step may hold      `@/lib/market/setup/*`, unchanged: which
//                             market card renders, what a domain change
//                             clears, what a rival refusal is called.
//   what leaving one writes   `POST /api/setup` with that step's own body
//                             (`SetupStepSave`), and the finish with the
//                             whole submission.
//
// **Every refusal is one line, and the step keeps it.** A step that is
// refused does not advance; the line sits under the question, in the same
// words the finish would use for the same refusal.
//
// **Nothing on any step waits on the pass.** The deep pass is sent when
// Check is saved, so Connect overlaps the wait — the founder is never held
// at a control.
//
// **One network round-trip decides a domain.** Unchanged from the one-screen
// setup: whether an address resolves in DNS (REQ-021 c9) and its canonical
// eTLD+1 are both `POST /api/setup/domain`'s, because the parser imports
// `node:net` and cannot be bundled for a browser at all.
//
// **Rivals are sought again whenever the address or the market changes**
// (issue 750): `POST /api/setup/rivals` answers for the address and market
// on screen, an answer for an address the founder has since replaced is
// dropped, and a request that fails settles the card as none found.
"use client";

import type React from "react";
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { Clock4, ExternalLink } from "lucide-react";
import { GUARANTEE_DAYS, OFFER_BOOKING_URL, OFFER_CALL_MINUTES, PRICE_EUR_CENTS } from "@/lib/config/constants";
import { euros } from "@/lib/account/offer/launch";
import { Surface } from "@/ui/layout";
import { fill } from "@/lib/presentation/copy/fill";
import type { SetupWords } from "./words";
import {
  onMarketConcluded,
  onRivalsConcluded,
  onSuggestionsSettled,
  settledCategory,
  validateSetup,
  type SetupState,
} from "@/lib/market/setup/state";
import { preselected, type DestinationKind } from "@/lib/publish/setup/cards";
import { businessFrom, jobFrom, type BusinessDraft } from "./_setup/business";
import { CheckStep } from "./CheckStep";
import { SiteCard } from "./MarketCard";
import { PublishingCard } from "./PublishingCard";
import { PassStatusLine } from "./PassStatusLine";
import {
  BAR,
  BAR_INNER,
  BODY,
  CONNECT_ARMS,
  FRAME,
  PRIMARY,
  QUESTION,
  QUESTION_HEAD,
  REGION,
  SETUP_ARMS,
} from "./frame";
import { SetupHeader } from "./SetupHeader";
import {
  nextStep,
  previousStep,
  SETUP_STEPS,
  stepIndex,
  type SetupStepId,
} from "./steps";
import type { SetupScreenModel } from "./_setup/facts";
import type { SetupRefusal, SetupResult, SetupStepResult, SetupSubmission } from "./submit";
import type { ResolveDomainResponse } from "@/app/api/setup/domain/route";
import type { HostnameState } from "@/lib/publish/destinations/hosted/hostname";
import { CheckConnection } from "../_destination/CheckConnection";
import { CHECK_KEYS, ConnectBar } from "./connect/parts";
import type { SeekRivalsResponse } from "@/app/api/setup/rivals/route";

/** Every refusal the founder can be shown, as a written line. `SetupResult`'s
 *  `already_complete` is absent on purpose: a founder who has completed
 *  setup is *taken onward* (REQ-025 c4), never shown a refusal. */
const REFUSAL_COPY = {
  address_missing: "setup.address.missing",
  market_missing: "setup.market.missing",
  invalid_domain: "setup.address.refused.unreachable",
  no_active_access: "setup.refused.no-access",
  too_many_competitors: "setup.competitors.refused.set-full",
  invalid_label: "setup.destination.label.refused.invalid",
  label_taken: "setup.destination.label.refused.taken",
  could_not_ask: "setup.refused.could-not-ask",
} as const satisfies Record<
  Exclude<SetupRefusal, "already_complete"> | "address_missing" | "market_missing" | "could_not_ask",
  keyof SetupWords
>;

/** Each step's question and the line under it. */
const STEP_COPY = {
  site: { question: "setup.step.site.question", line: "setup.step.site.line" },
  check: { question: "setup.step.check.question", line: "setup.step.check.line" },
  publishing: { question: "setup.step.publishing.question", line: "setup.step.publishing.line" },
} as const satisfies Record<SetupStepId, { question: keyof SetupWords; line: keyof SetupWords }>;

/** The clock Check's status line is written in; the zone is the reader's browser's. */
const TIME_LOCALE = "en-US";
const subscribeNever = () => () => {};

/** The step's one primary, whichever control it is: a test hook, not a sentence. */
const ONWARDS_TEST_ID = "setup-onwards";

/** Where leaving setup leads: the app, the pass already running (issue #782). An internal route name. */
const APP_PATH = "/app";

const ICON = { strokeWidth: 1.75, "aria-hidden": true } as const;

async function resolveDomain(host: string): Promise<ResolveDomainResponse> {
  const response = await fetch("/api/setup/domain", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ host }),
  });
  return (await response.json()) as ResolveDomainResponse;
}

async function seekRivals(domain: string, category: string | null): Promise<SeekRivalsResponse> {
  const response = await fetch("/api/setup/rivals", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ domain, category }),
  });
  if (!response.ok) throw new Error(`POST /api/setup/rivals: ${response.status}`);
  return (await response.json()) as SeekRivalsResponse;
}

/** The market the server is asked about: the one stated, or `null` for the
 *  one the address's own report infers. */
function statedCategory(state: SetupState): string | null {
  return state.market.state === "stated" ? state.market.category : null;
}

export function SetupForm(p: { model: SetupScreenModel & { launchPrice?: string | null; founderPlace?: number | null; late?: boolean; publishTime?: string | null }; words: SetupWords }): React.JSX.Element {
  const w = p.words;
  const router = useRouter();
  const defaults = preselected(p.model.cards);

  const [step, setStep] = useQueryState(
    "step",
    parseAsStringLiteral(SETUP_STEPS).withDefault(p.model.openAt),
  );
  const [state, setState] = useState<SetupState>(p.model.state);
  const [business, setBusiness] = useState<BusinessDraft>(() => businessFrom(p.model.business));
  const [job, setJob] = useState(() => jobFrom(p.model.business));
  const [answers, setAnswers] = useState(p.model.answers);
  // SPEC.md §5 (2026-09-12): the voice as the founder will leave it — what
  // the scan read, or what they already saved over it.
  const [voiceDraft, setVoiceDraft] = useState(p.model.voiceText);
  // D66: the site's country and language, opened on what was read of it;
  // the founder's answer is what is saved.
  const [locale, setLocale] = useState(p.model.locale);
  // D67: the city or area it serves, opened on what was read. It is sent
  // once it holds something or the founder has touched it: an empty field
  // nobody touched is no answer.
  const [place, setPlace] = useState<{ value: string; answered: boolean }>({ value: p.model.place, answered: p.model.place !== "" });
  const [destination, setDestination] = useState<DestinationKind>(defaults.destination);
  // SPEC §5 (2026-09-12): the subdomain label is the customer's, and the
  // card is drawn with the default until they change it.
  const [label, setLabel] = useState(hostedLabel(p.model));
  const [refusal, setRefusal] = useState<keyof typeof REFUSAL_COPY | null>(null);
  // Issue 1196: React's pending state, so the step's button is disabled and
  // spins from the press until the step answers or the screen moves on.
  const [saving, startSaving] = useTransition();
  // Whether the last step is saved, so a second check does not save it again.
  const finished = useRef(false);
  // What the founder's last check said of the hosted address; `undefined` is "not asked".
  const [connection, setConnection] = useState<HostnameState | undefined>(undefined);

  // The address given and the market known, as the server is asked about
  // them. The screen opens settled — a free upgrade's rivals came with the
  // page — so a request goes only once one of these moves.
  const soughtDomain = state.siteDomain;
  const soughtCategory = statedCategory(state);
  const unsettled =
    state.suggestions.state === "seeking" || state.suggestions.state === "awaiting_market";
  useEffect(() => {
    if (soughtDomain === null || !unsettled) return;
    let current = true;
    void seekRivals(soughtDomain, soughtCategory)
      .then(
        (answer) => answer,
        (): SeekRivalsResponse => ({ candidates: [], reasons: {}, market: null }),
      )
      .then((answer) => {
        if (!current) return;
        setState((now) => {
          if (now.siteDomain !== soughtDomain || statedCategory(now) !== soughtCategory) return now;
          // D28 (#1185): the market ReachKit concluded takes the card, unless
          // the founder stated one — then theirs stands.
          const known = answer.market === null ? now : onMarketConcluded(now, answer.market);
          // Only a card that is seeking settles. `null` — no market known —
          // leaves a card waiting on its market as it is; a seeking card
          // told there is none settles as none found rather than seeking on.
          if (known.suggestions.state !== "seeking") return known;
          const candidates = answer.candidates ?? [];
          // Rivals ReachKit concluded are the set; leaving the step as it is
          // accepts them (D28). Anything else is offered to pick from.
          return Object.keys(answer.reasons).length > 0
            ? onRivalsConcluded(known, candidates, answer.reasons, p.model.competitorsMax)
            : onSuggestionsSettled(known, candidates);
        });
      });
    return () => {
      current = false;
    };
  }, [soughtDomain, soughtCategory, unsettled, p.model.competitorsMax]);

  /** The whole of what the finish carries — the three steps' answers as one
   *  closed shape (REQ-025 c1). `null` where an answer the finish needs is
   *  still missing, with the refusal that says which. */
  function submission():
    | { ok: true; submission: SetupSubmission }
    | { ok: false; because: keyof typeof REFUSAL_COPY } {
    const checked = validateSetup(state);
    if (!checked.ok) return { ok: false, because: checked.because };
    const category = settledCategory(state);
    if (state.siteDomain === null || category === null) {
      return { ok: false, because: "market_missing" };
    }
    return {
      ok: true,
      submission: {
        domain: state.siteDomain,
        category,
        competitors: state.rivals.map((rival) => rival.domain),
        destination:
          destination === "hosted"
            ? { kind: "hosted", label }
            : { kind: "wordpress", connectLater: true },
        voiceText: voiceDraft,
        // Issue #783: the site has a zone before its first draft is selected.
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        locale,
        ...(place.answered ? { place: place.value } : {}),
      },
    };
  }

  /** What leaving this step writes. `null` for a step whose answer the
   *  finish carries — publishing, which is the last. */
  function stepBody(): Record<string, unknown> | null {
    switch (step) {
      case "site": {
        if (state.siteDomain === null) return null;
        return { step, domain: state.siteDomain, locale, ...(place.answered ? { place: place.value } : {}) };
      }
      case "check": {
        const category = settledCategory(state);
        if (category === null) return null;
        // #970: the lists as the founder left them. What is *stored* is what
        // they took out and added, worked out by the server against the same
        // reading this screen was drawn from.
        return {
          step,
          category,
          competitors: state.rivals.map((rival) => rival.domain),
          lists: business,
          job,
          answers,
          voiceText: voiceDraft,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        };
      }
      case "publishing":
        return null;
    }
  }

  async function post<T>(body: unknown): Promise<T> {
    const response = await fetch("/api/setup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return (await response.json()) as T;
  }

  /** The last step's save: the whole submission (REQ-025 c1). `true` once
   *  setup is complete, or was already (REQ-025 c4); a refusal is said under the step. */
  async function finish(): Promise<boolean> {
    if (finished.current) return true;
    const carried = submission();
    if (!carried.ok) {
      setRefusal(carried.because);
      return false;
    }
    try {
      const answer = await post<SetupResult>({ step: "finish", ...carried.submission });
      if (answer.ok || answer.refused === "already_complete") {
        finished.current = true;
        setRefusal(null);
        return true;
      }
      setRefusal(answer.refused);
    } catch {
      // The request never came back: said, not swallowed.
      setRefusal("could_not_ask");
    }
    return false;
  }

  /** Saving the last step and going into the app: WordPress's Continue, and the hosted address's *Do this later*. */
  async function finishAndLeave(): Promise<void> {
    if (await finish()) router.push(APP_PATH);
  }

  /** Leaving the step forward: the step's own save, then the next step. */
  async function onwards(): Promise<void> {
    const after = nextStep(step);

    if (after === null) {
      await finishAndLeave();
      return;
    }

    const body = stepBody();
    if (body === null) {
      // Site with no address, or Check with no market: the same refusals the
      // finish gives, said before the founder is carried past them.
      setRefusal(state.siteDomain === null ? "address_missing" : "market_missing");
      return;
    }

    try {
      const answer = await post<SetupStepResult>(body);
      if (!answer.ok) {
        if (answer.refused === "already_complete") {
          router.push(APP_PATH);
          return;
        }
        setRefusal(answer.refused);
        return;
      }
    } catch {
      setRefusal("could_not_ask");
      return;
    }
    setRefusal(null);
    void setStep(after);
  }

  /** Back never refuses: a founder going the other way is not answering
   *  anything, and their answers are already on screen. */
  function back(): void {
    const before = previousStep(step);
    if (before === null) return;
    setRefusal(null);
    void setStep(before);
  }

  const at = stepIndex(step);
  const pagesRead = p.model.profile?.pagesRead ?? 0;
  // The pass's start, on the reader's clock: written only once the browser runs.
  const inBrowser = useSyncExternalStore(subscribeNever, () => true, () => false);
  const started =
    inBrowser && p.model.passStartedAt !== null
      ? new Intl.DateTimeFormat(TIME_LOCALE, { hour: "numeric", minute: "2-digit" }).format(
          Date.parse(p.model.passStartedAt),
        )
      : null;
  // The site's own mark stands beside its domain only while the domain is the one the profile was read for.
  const profile = p.model.profile;
  const hasLogo = profile?.hasLogo === true && profile.domain === state.siteDomain;
  const connecting = step === "publishing";
  // Connect's line promises a first page only while a pass is writing it.
  const line = connecting && p.model.passStage === null ? "setup.connect.lead" : STEP_COPY[step].line;
  const head = (
    <div className={QUESTION_HEAD}>
      {step === "site" ? (
        <p className="flex items-center gap-1.5 text-sm text-base-content/70" data-testid="setup-step-time">
          <Clock4 {...ICON} size={16} />
          {w["setup.step.time"]}
        </p>
      ) : null}
      <h1 className="text-(length:--h1) leading-tight tracking-[-0.03em] wrap-anywhere">{w[STEP_COPY[step].question]}</h1>
      <p className="text-base-content/80" data-testid="setup-step-line">
        {w[line]}
      </p>
    </div>
  );
  const backButton =
    at === 0 ? undefined : (
      <button type="button" className="btn btn-ghost h-11 text-(length:--t-body) text-primary" disabled={saving} onClick={back}>
        {w["setup.back"]}
      </button>
    );

  return (
    // The page frame (owner's review of #938): at least the viewport tall,
    // with the action bar as its last row — so the bar lands on the bottom
    // of a short page and stays pinned over a long one.
    <div className={FRAME}>
      <SetupHeader step={step} words={w}>
        {step === "site" ? (
          <SetupOffer launchPrice={p.model.launchPrice ?? null} place={p.model.founderPlace ?? null} late={p.model.late === true} words={w} />
        ) : null}
        {step === "check" && started !== null ? (
          <p className="text-(length:--t-sm) text-base-content/80" role="status" data-testid="setup-check-status">
            {fill(w["setup.check.status"], { time: started })}
          </p>
        ) : null}
        {step === "publishing" ? (
          <PassStatusLine stage={p.model.passStage} channel={p.model.passChannel} started={started} words={w} />
        ) : null}
      </SetupHeader>

      <Surface arms={connecting ? CONNECT_ARMS : SETUP_ARMS}>
        <main className={BODY} data-testid="setup-form" data-step={step}>
          {/* The step is keyed, so each step mounts fresh and rises in once; reduced motion draws it in place. */}
          <div key={step} className={`${QUESTION} motion-safe:animate-rise`} data-frame={REGION.columns}>
            {connecting ? null : head}

            {step === "site" ? (
              <SiteCard
                state={state}
                setState={setState} words={w}
                resolveDomain={resolveDomain}
                hasLogo={hasLogo}
                locale={locale}
                setLocale={setLocale}
                place={place.value}
                setPlace={(value, by) => setPlace({ value, answered: by === "founder" || value !== "" })}
              />
            ) : null}

            {step === "check" ? (
              <CheckStep
                state={state}
                setState={setState}
                questions={p.model.questions} words={w}
                competitorsMax={p.model.competitorsMax}
                resolveDomain={resolveDomain}
                pagesRead={pagesRead}
                hasLogo={hasLogo}
                draft={business}
                onDraft={setBusiness}
                job={job}
                onJob={setJob}
                answers={answers}
                onAnswers={setAnswers}
                profile={p.model.profile}
                voice={voiceDraft}
                onVoice={setVoiceDraft}
              />
            ) : null}

            {step === "publishing" ? (
              <PublishingCard
                cards={p.model.cards}
                siteDomain={state.siteDomain}
                cnameTarget={p.model.cnameTarget}
                destination={destination}
                onDestination={setDestination}
                label={label}
                onLabel={setLabel}
                head={head} words={w}
                publishTime={p.model.publishTime ?? null}
                {...(connection === undefined ? {} : { connection })}
              />
            ) : null}
          </div>

          {refusal === null ? null : (
            <div
              role="alert"
              className="alert alert-error alert-soft text-sm"
              data-testid="setup-submit-refusal"
            >
              {w[REFUSAL_COPY[refusal]]}
            </div>
          )}
        </main>
      </Surface>

      {/* A `<footer>` (#328): it stands outside the `Surface`'s `<main>`, so
          as a `<div>` it was content in no landmark at all. Edge to edge and
          pinned, so the step's action is always on screen (SPEC §5, 2026-09-20). */}
      <footer className={BAR}>
        {/* On the hosted address the check is the one primary, and it saves the step first. */}
        {connecting && destination === "hosted" ? (
          <ConnectBar back={backButton} live={connection === "live"} onLater={() => startSaving(finishAndLeave)} busy={saving} words={w}>
            <CheckConnection
              key={label} // An answer about another name is no answer about this one.
              draft={null}
              keys={CHECK_KEYS}
              words={w}
              pressClass={connection === "live" ? "hidden" : PRIMARY}
              prepare={finish}
              pressTestId={ONWARDS_TEST_ID}
              onAnswer={(answer) => {
                if (answer.outcome === "asked") setConnection(answer.state);
              }}
            />
          </ConnectBar>
        ) : (
          <div className={BAR_INNER} data-frame={REGION.bar}>
            {backButton}
            <button
              type="button"
              className={`${PRIMARY} ms-auto`}
              disabled={saving}
              aria-busy={saving}
              data-testid={ONWARDS_TEST_ID}
              onClick={() => startSaving(onwards)}
            >
              {saving ? <span className="loading loading-spinner loading-sm" aria-hidden /> : null}
              {w["setup.continue"]}
            </button>
          </div>
        )}
      </footer>
    </div>
  );
}

/** The label the hosted card was composed with — the founder's own, or the
 *  default they have not changed. Read off the card rather than named again
 *  here, so "the value they were shown" and "the value the field opens on"
 *  are one fact (SPEC §5). */
function hostedLabel(model: SetupScreenModel): string {
  const hosted = model.cards.destination.find((option) => option.kind === "hosted");
  if (hosted?.label === undefined) {
    throw new Error("SetupForm: the hosted destination must always carry a subdomain label.");
  }
  return hosted.label;
}

/** The site step's offer line, keyed by the founder place, never the clock: a holder is offered the call, everyone else an email. */
function SetupOffer(p: { launchPrice: string | null; place: number | null; late: boolean; words: SetupWords }): React.JSX.Element {
  const w = p.words;
  const address = w["chrome.footer.contact.address"];
  const mail = (label: string): React.JSX.Element => (
    <a className="link link-primary" href={`mailto:${address}`}>
      {label}
    </a>
  );
  // The address sits inside the sentence, so the sentence is split around it to draw it as a link.
  const withMail = (key: "offer.setup.place.reply" | "offer.setup.help.all"): React.JSX.Element => {
    const [before = "", after = ""] = fill(w[key], { address: "\u0000" }).split("\u0000");
    return (
      <>
        {before}
        {mail(address)}
        {after}
      </>
    );
  };
  if (p.place !== null) {
    return (
      <p className="min-w-0 text-(length:--t-sm) text-base-content/80 wrap-anywhere" data-testid="setup-offer">
        {/* A place is only taken at the Founding 20 Launch price. */}
        <strong>{fill(w["offer.setup.place"], { place: String(p.place) })}</strong>
        {` ${fill(w["offer.setup.place.line"], { price: p.launchPrice ?? euros(PRICE_EUR_CENTS) })} `}
        {`${fill(w["offer.setup.place.call"], { callMinutes: String(OFFER_CALL_MINUTES) })} `}
        {/* Until a booking link exists the call is booked by email. */}
        {OFFER_BOOKING_URL === "" ? (
          withMail("offer.setup.place.reply")
        ) : (
          <a className="link link-primary inline-flex items-center gap-1" href={OFFER_BOOKING_URL} target="_blank" rel="noopener">
            {w["offer.setup.book"]}
            <ExternalLink aria-hidden size={16} strokeWidth={1.75} />
            <span className="sr-only">{w["draft.live.new-tab"]}</span>
          </a>
        )}
      </p>
    );
  }
  const lead =
    p.launchPrice === null
      ? null
      : p.late
        ? fill(w["offer.setup.late"], { guaranteeDays: String(GUARANTEE_DAYS) })
        : w["offer.setup.lock.line"];
  return (
    <p className="min-w-0 text-(length:--t-sm) text-base-content/80 wrap-anywhere" data-testid="setup-offer">
      {p.launchPrice === null ? null : <strong>{fill(w["offer.setup.lock"], { price: p.launchPrice })}</strong>}
      {lead === null ? null : ` ${lead} `}
      {withMail("offer.setup.help.all")}
    </p>
  );
}
