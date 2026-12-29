// docs/SPEC.md §5 — setup's first step, Site: saving it finishes setup and starts the reading, and Connect is `/setup/connect`.
//
// It asks for the website, and shows the country and place read of it to change. What is refused is said once, on this
// screen, with everything typed still in it.
"use client";

import type React from "react";
import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Clock4, ExternalLink } from "lucide-react";
import { GUARANTEE_DAYS, OFFER_BOOKING_URL, OFFER_CALL_MINUTES, PRICE_EUR_CENTS } from "@/lib/config/constants";
import { euros } from "@/lib/account/offer/launch";
import { Surface } from "@/ui/layout";
import { fill } from "@/lib/presentation/copy/fill";
import type { SetupWords } from "./words";
import { SiteCard } from "./SiteCard";
import { BAR, BAR_INNER, BODY, FRAME, PRIMARY, QUESTION, QUESTION_HEAD, REGION, SETUP_ARMS } from "./frame";
import { Refused, signedOut } from "./Refused";
import { SetupHeader } from "./SetupHeader";
import type { SetupScreenModel } from "./_setup/provider";
import type { SetupRefusal, SetupResult, SetupSubmission } from "./submit";

/** What is wrong with the address, said under its field. */
const ADDRESS_REFUSAL = {
  address_missing: "setup.address.missing",
  not_a_domain: "setup.address.refused.not-a-domain",
  invalid_domain: "setup.address.refused.unreachable",
  website_held: "setup.address.refused.held",
} as const satisfies Record<string, keyof SetupWords>;

/** What is wrong with anything else, said under the card. A founder who has completed setup is taken onward, never refused. */
const REFUSAL_COPY = {
  no_active_access: "setup.refused.no-access",
  could_not_ask: "setup.refused.could-not-ask",
  signed_out: "setup.refused.signed-out",
} as const satisfies Record<Exclude<SetupRefusal, "already_complete" | "not_a_place" | keyof typeof ADDRESS_REFUSAL> | "could_not_ask" | "signed_out", keyof SetupWords>;

type Refusal = "not_a_place" | keyof typeof ADDRESS_REFUSAL | keyof typeof REFUSAL_COPY;
const isAddress = (refusal: Refusal): refusal is keyof typeof ADDRESS_REFUSAL => refusal in ADDRESS_REFUSAL;

/** The next step. An internal route name. */
const CONNECT_PATH = "/setup/connect";
const FORM_ID = "setup-site";
/** The step this screen is: a step handle, not a sentence. */
const STEP = "site" as const;

/** An ended session is an answer, so the form stays and says it; any other failure throws. */
async function save(submission: SetupSubmission): Promise<SetupResult | { ok: false; refused: "signed_out" }> {
  const response = await fetch("/api/setup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(submission),
  });
  if (signedOut(response)) return { ok: false, refused: "signed_out" };
  if (!response.ok && response.status !== 422) throw new Error(`POST /api/setup: ${response.status}`);
  return (await response.json()) as SetupResult;
}

export function SetupForm(p: { model: SetupScreenModel; words: SetupWords }): React.JSX.Element {
  const { model, words: w } = p;
  const router = useRouter();
  const [address, setAddress] = useState(model.held ?? model.domain);
  const [editing, setEditing] = useState(model.held !== null || model.domain === "");
  // `null` until the founder answers; what was read of one address is never shown beside another.
  const [locale, setLocale] = useState<string | null>(null);
  const [place, setPlace] = useState<string | null | undefined>(undefined);
  const [refusal, setRefusal] = useState<Refusal | null>(model.held === null ? null : "website_held");
  const none = model.domain === "";
  const [saving, startSaving] = useTransition();
  const [leaving, setLeaving] = useState(false);
  const busy = saving || leaving;

  const typed = address.trim();
  const read = typed === model.domain ? model : { locale: "", place: null };
  const shown = { locale: locale ?? read.locale, place: place === undefined ? read.place : place };

  function refuse(because: Refusal): void {
    setRefusal(because);
    if (isAddress(because)) setEditing(true);
  }

  async function finish(): Promise<void> {
    if (typed === "") return refuse("address_missing");
    try {
      const answer = await save({
        domain: typed,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        ...(shown.locale === "" ? {} : { locale: shown.locale }),
        // None is sent as no answer, so the first pass reads it.
        ...(shown.place === null ? {} : { place: shown.place }),
      });
      if (!answer.ok && answer.refused !== "already_complete") return refuse(answer.refused);
    } catch {
      return refuse("could_not_ask");
    }
    setLeaving(true);
    router.replace(CONNECT_PATH);
  }

  return (
    <div className={FRAME}>
      <SetupHeader step={STEP} words={w}>
        <SetupOffer launchPrice={model.launchPrice} place={model.founderPlace} late={model.late} words={w} />
      </SetupHeader>

      <Surface arms={SETUP_ARMS}>
        <main className={BODY} data-testid="setup-form">
          <form
            id={FORM_ID}
            noValidate
            className={`${QUESTION} motion-safe:animate-rise`}
            data-frame={REGION.columns}
            onSubmit={(event: FormEvent) => {
              event.preventDefault();
              if (busy) return;
              setRefusal(null);
              startSaving(finish);
            }}
          >
            <div className={QUESTION_HEAD}>
              {model.freePage === null ? null : <p className="font-semibold">{w["flow.setup.site"]}</p>}
              <p className="flex items-center gap-1.5 text-sm text-base-content/70" data-testid="setup-step-time">
                <Clock4 aria-hidden strokeWidth={1.75} size={16} />
                {w["setup.step.time"]}
              </p>
              <h1 className="text-(length:--h1) leading-tight tracking-[-0.03em] wrap-anywhere">{w[none ? "setup.step.site.question.empty" : "setup.step.site.question"]}</h1>
              <p className="text-base-content/80" data-testid="setup-step-line">
                {w[none ? "setup.step.site.line.empty" : "setup.step.site.line"]}
              </p>
            </div>
            <SiteCard
              address={address}
              setAddress={(value) => {
                setAddress(value);
                setRefusal(null);
              }}
              editing={editing}
              known={!none}
              onEdit={() => setEditing(true)}
              refusal={refusal !== null && isAddress(refusal) ? ADDRESS_REFUSAL[refusal] : null}
              hasLogo={model.hasLogo}
              locale={shown.locale}
              setLocale={(value) => {
                setLocale(value);
                // A place belongs to its country: another country's is read again, and one typed before any was chosen stands.
                if (shown.locale !== "") setPlace(value === read.locale ? undefined : null);
              }}
              place={shown.place}
              setPlace={(value) => {
                setPlace(value);
                setRefusal(null);
              }}
              placeRefusal={refusal === "not_a_place" ? w["settings.market.place.refused"] : null}
              words={w}
            />
          </form>

          {refusal === null || refusal === "not_a_place" || isAddress(refusal) ? null : (
            <div role="alert" className="alert alert-error alert-soft text-sm" data-testid="setup-submit-refusal">
              <Refused line={REFUSAL_COPY[refusal]} words={w} />
            </div>
          )}
        </main>
      </Surface>

      {/* A `<footer>`: it stands outside the `Surface`'s `<main>`, edge to edge and pinned, so the
          step's action is always on screen (SPEC §5). */}
      <footer className={BAR}>
        <div className={BAR_INNER} data-frame={REGION.bar}>
          <button type="submit" form={FORM_ID} className={`${PRIMARY} ms-auto`} disabled={busy} aria-busy={busy} data-testid="setup-onwards">
            {busy ? <span className="loading loading-spinner loading-sm" aria-hidden /> : null}
            {w["setup.continue"]}
          </button>
        </div>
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
