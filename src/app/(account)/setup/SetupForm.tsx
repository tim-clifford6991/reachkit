// docs/SPEC.md §5 Three saved steps — setup, as three saved
// steps: Site, Check, Connect. Each step saves as it is left so a reload
// resumes; finishing reaches the app at once.
//
// This file is the whole of the wizard and holds no rule of its own: the step on screen is the URL's (`?step=`, `nuqs`),
// with `model.openAt` where a founder who closed the tab comes back to; what a step may hold is `@/lib/market/setup/*`;
// what leaving one writes is `POST /api/setup` with that step's own body, and the finish with the whole submission.
//
// **Every refusal is one line, and the step keeps it**, in the words the finish would use for the same refusal.
//
// **Nothing on any step waits on the pass.** It is sent when Check is saved, so Connect overlaps the wait.
//
// **One network round-trip decides a domain**: whether it resolves (REQ-021 c9) and its canonical eTLD+1 are both
// `POST /api/setup/domain`'s, because the parser imports `node:net` and cannot be bundled for a browser.
//
// **Rivals are sought again whenever the address or the market changes** (issue 750): an answer for an address since
// replaced is dropped, and a request that fails settles the card as none found.
"use client";

import type React from "react";
import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { Clock4, ExternalLink } from "lucide-react";
import { GUARANTEE_DAYS, OFFER_BOOKING_URL, OFFER_CALL_MINUTES, PRICE_EUR_CENTS } from "@/lib/config/constants";
import { euros } from "@/lib/account/offer/launch";
import { Surface } from "@/ui/layout";
import { fill } from "@/lib/presentation/copy/fill";
import type { SetupWords } from "./words";
import {
  onRivalsConcluded,
  onSuggestionsSettled,
  settledCategory,
  validateSetup,
  type SetupState,
} from "@/lib/market/setup/state";
import { DEFAULT_HOSTED_LABEL } from "@/lib/publish/destinations/hosted/label";
import { businessFrom, jobFrom, type BusinessDraft } from "./_setup/business";
import { Settlers, settleAll, useFreshReading, useShowRefused, type Answers, type Settle } from "./_setup/settle";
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
  signed_out: "setup.refused.signed-out",
} as const satisfies Record<
  Exclude<SetupRefusal, "already_complete"> | "address_missing" | "market_missing" | "could_not_ask" | "signed_out",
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
  // A server that could not answer is not an address that does not resolve.
  if (!response.ok) throw new Error(`POST /api/setup/domain: ${response.status}`);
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
  // The description is of one address: once a changed one is saved, the server's reading of it replaces the old site's.
  const [describedFor, setDescribedFor] = useState(p.model.state.siteDomain);
  if (describedFor !== p.model.state.siteDomain) {
    setDescribedFor(p.model.state.siteDomain);
    setBusiness(businessFrom(p.model.business));
    setJob(jobFrom(p.model.business));
    setAnswers(p.model.answers);
    setVoiceDraft(p.model.voiceText);
  }
  // Each field still being typed, settled by the step's own press; a refusal is brought into view.
  const [settlers] = useState(() => new Set<Settle>());
  const showRefused = useShowRefused();
  const { waiting, awaitReading } = useFreshReading(p.model.state.siteDomain);
  // D66: the site's country and language, opened on what was read of it;
  // the founder's answer is what is saved.
  const [locale, setLocale] = useState(p.model.locale);
  // D67: the city or area it serves, opened on what was read. It is sent
  // once it holds something or the founder has touched it: an empty field
  // nobody touched is no answer.
  const [place, setPlace] = useState<{ value: string; answered: boolean }>({ value: p.model.place, answered: p.model.place !== "" });
  // SPEC §5 (2026-09-12): the subdomain label is the customer's, and the
  // card is drawn with the default until they change it.
  const [label, setLabel] = useState<string>(DEFAULT_HOSTED_LABEL);
  const [refusal, setRefusal] = useState<keyof typeof REFUSAL_COPY | null>(null);
  // Issue 1196: React's pending state, so the step's button is disabled and
  // spins from the press until the step answers or the screen moves on.
  const [saving, startSaving] = useTransition();
  // Whether the last step is saved, so a second check does not save it again.
  const [finished, setFinished] = useState(false);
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
        (): SeekRivalsResponse => ({ candidates: [], chosen: false }),
      )
      .then((answer) => {
        if (!current) return;
        setState((now) => {
          if (now.siteDomain !== soughtDomain || statedCategory(now) !== soughtCategory) return now;
          // Only a card that is seeking settles. `null` — no market known —
          // leaves a card waiting on its market as it is; a seeking card
          // told there is none settles as none found rather than seeking on.
          if (now.suggestions.state !== "seeking") return now;
          const candidates = answer.candidates ?? [];
          // The report's own rivals are the set; leaving the step as it is
          // accepts them. Anything else is offered to pick from.
          return answer.chosen
            ? onRivalsConcluded(now, candidates, {}, p.model.competitorsMax)
            : onSuggestionsSettled(now, candidates);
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
        destination: { kind: "hosted", label },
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
  function stepBody({ state, business }: Answers): Record<string, unknown> | null {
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

  /** An ended session is an answer, so the form stays and says it; any other failure throws. */
  async function post<T>(body: unknown): Promise<T | { ok: false; refused: "signed_out" }> {
    const response = await fetch("/api/setup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    // The middleware answers a request with no session by sending it to sign-in.
    if (response.status === 401 || response.redirected) return { ok: false, refused: "signed_out" };
    if (!response.ok && response.status !== 422) throw new Error(`POST /api/setup: ${response.status}`);
    return (await response.json()) as T;
  }

  /** The last step's save: the whole submission (REQ-025 c1). `true` once
   *  setup is complete, or was already (REQ-025 c4); a refusal is said under the step. */
  async function finish(): Promise<boolean> {
    if (finished) return true;
    const carried = submission();
    if (!carried.ok) {
      setRefusal(carried.because);
      return false;
    }
    try {
      const answer = await post<SetupResult>({ step: "finish", ...carried.submission });
      if (answer.ok || answer.refused === "already_complete") {
        // The name as saved, over anything typed while the save ran.
        setLabel(label);
        setFinished(true);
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

  /** The finish as the check and the mail run it: busy, so nothing is edited while it saves. */
  const prepare = (): Promise<boolean> => new Promise((settle) => startSaving(async () => settle(await finish())));

  /** Saving the last step and going into the app: *Do this later*. */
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

    const settled = await settleAll(settlers, { state, business });
    setState(settled.now.state);
    setBusiness(settled.now.business);
    if (settled.refused) return showRefused();
    const body = stepBody(settled.now);
    if (body === null) {
      // No address or no market: the finish's own refusals, said before the founder is carried past them.
      setRefusal(settled.now.state.siteDomain === null ? "address_missing" : "market_missing");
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
    if (body.domain !== undefined && body.domain !== p.model.state.siteDomain) awaitReading();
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
  const clock = (at: string | null): string | null =>
    inBrowser && at !== null ? new Intl.DateTimeFormat(TIME_LOCALE, { hour: "numeric", minute: "2-digit" }).format(Date.parse(at)) : null;
  const started = clock(p.model.passStartedAt);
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
  // Once the last step is saved nothing earlier can be, so there is no way back to edit it.
  const backButton =
    at === 0 || finished ? undefined : (
      <button type="button" className="btn btn-ghost h-11 text-(length:--t-body) text-primary" disabled={saving || waiting} onClick={back}>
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
          <PassStatusLine stage={p.model.passStage} startedAt={p.model.passStartedAt} clock={clock} words={w} />
        ) : null}
      </SetupHeader>

      <Surface arms={connecting ? CONNECT_ARMS : SETUP_ARMS}>
        <main className={BODY} data-testid="setup-form" data-step={step}>
          {/* The step is keyed, so each step mounts fresh and rises in once; reduced motion draws it in place. */}
          <Settlers value={settlers}>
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

            {/* The old site's description is never drawn beside the new address. */}
            {step === "check" && waiting ? <div className="skeleton h-80 w-full" aria-hidden /> : null}
            {step === "check" && !waiting ? (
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
                siteDomain={state.siteDomain}
                cnameTarget={p.model.cnameTarget}
                label={label}
                onLabel={setLabel}
                saved={finished}
                prepare={prepare}
                head={head} words={w}
                publishTime={p.model.publishTime ?? null}
                {...(connection === undefined ? {} : { connection })}
              />
            ) : null}
          </div>
          </Settlers>

          {refusal === null ? null : (
            <div
              role="alert"
              className="alert alert-error alert-soft text-sm"
              data-testid="setup-submit-refusal"
            >
              <span>
                {w[REFUSAL_COPY[refusal]]}
                {/* Its own tab: what was typed is in this one. */}
                {refusal !== "signed_out" ? null : (
                  <a className="link ms-1" href="/signin" target="_blank" rel="noopener">{w["chrome.nav.signin"]} <span className="sr-only">{w["draft.live.new-tab"]}</span></a>
                )}
              </span>
            </div>
          )}
        </main>
      </Surface>

      {/* A `<footer>` (#328): it stands outside the `Surface`'s `<main>`, so
          as a `<div>` it was content in no landmark at all. Edge to edge and
          pinned, so the step's action is always on screen (SPEC §5, 2026-09-20). */}
      <footer className={BAR}>
        {/* On the last step the check is the one primary, and it saves the step first. */}
        {connecting ? (
          <ConnectBar back={backButton} live={connection === "live"} onLater={() => startSaving(finishAndLeave)} busy={saving} words={w}>
            <CheckConnection
              key={label} // An answer about another name is no answer about this one.
              draft={null}
              keys={CHECK_KEYS}
              words={w}
              pressClass={connection === "live" ? "hidden" : PRIMARY}
              prepare={prepare}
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
              // Busy, too, while the saved address's own description is read.
              disabled={saving || waiting}
              aria-busy={saving || waiting}
              data-testid={ONWARDS_TEST_ID}
              onClick={() => startSaving(onwards)}
            >
              {saving || waiting ? <span className="loading loading-spinner loading-sm" aria-hidden /> : null}
              {w["setup.continue"]}
            </button>
          </div>
        )}
      </footer>
    </div>
  );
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
