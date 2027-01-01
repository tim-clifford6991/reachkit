// SPEC §5 *Google connections*: each one drawn as Settings' line and as a row of setup's optional card, with the same
// states, words and dialog. daisyUI in place.
"use client";

import type React from "react";
import { Suspense, use, useEffect, useRef, useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { say } from "@/app/_toast/say";
import { fill } from "@/lib/presentation/copy/fill";
import { EditDialog, type DialogAnswer } from "../app/settings/EditDialog";
import { CARD_LEAD } from "../app/settings/frame";
import { SettingLine } from "../app/settings/panels/SettingRow";
import { chooseGoogleProfile, connectGoogle, disconnectGoogle } from "./actions";
import type { GoogleModel } from "./provider";
import type { GoogleWords } from "./words";

type Place = "setup" | "settings";
/** The chooser's field, and its value before a profile is chosen. */
const PROFILE_FIELD = "profile", NONE = "";
interface Props {
  model: GoogleModel;
  words: GoogleWords;
}

/** The answers that stand for one press alone; the rest are the stored state's own words. */
function passing(answer: string | null, { model, words }: Props): string | null {
  if (answer === "empty") return model.empty;
  // The access is still held there, so its own line stands: choosing is what is left.
  if (model.state === "choose") return null;
  return answer === "declined" ? words["settings.google.declined"] : answer === "failed" ? words["settings.google.failed"] : null;
}

/** What Google's return says of this kind, which names it in the address: kept while the screen stands, taken out of the address so the next visit does not say it, and
 *  focused, since a live region already on the page at load is not read out. */
function useAnswer(p: Props): { text: string | null; empty: boolean; spot: React.RefObject<HTMLParagraphElement | null>; clear: () => void } {
  const { model } = p, { kind } = model;
  const asked = useSearchParams().get(kind);
  const [answer, setAnswer] = useState(asked);
  const spot = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (asked === null) return;
    spot.current?.focus();
    const url = new URL(window.location.href);
    url.searchParams.delete(kind);
    window.history.replaceState(null, "", url);
  }, [asked, kind]);
  const waiting = model.state === "connected" ? null : passing(answer, p);
  const text = waiting !== null ? waiting : answer === "connected" && model.state === "connected" ? model.read : model.line;
  return { text, empty: waiting !== null && answer === "empty", spot, clear: () => setAnswer(null) };
}

function State({ model, words: w }: Props): React.JSX.Element {
  if (model.state === "connected") return <span className="badge badge-soft badge-sm badge-success">{w["settings.google.state.connected"]}</span>;
  if (model.state === "choose") return <span className="badge badge-soft badge-sm badge-warning">{w["settings.profile.state.choose"]}</span>;
  if (model.state === "ended") return <span className="badge badge-soft badge-sm badge-warning">{w["settings.google.state.ended"]}</span>;
  return <span className="text-sm text-base-content/70">{w["settings.google.state.none"]}</span>;
}

function Disconnect(p: Props & { onDone: () => void }): React.JSX.Element {
  const w = p.words;
  const button = useRef<HTMLButtonElement>(null);
  const [refused, setRefused] = useState(false);
  const [pending, start] = useTransition();
  function press(): void {
    setRefused(false);
    start(async () => {
      const gone = await disconnectGoogle(p.model.kind).catch(() => false);
      if (!gone) return setRefused(true);
      button.current?.closest("dialog")?.close();
      say(w["settings.google.disconnected"], "ok");
      p.onDone();
    });
  }
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <p className={CARD_LEAD}>{p.model.leaving}</p>
      <button ref={button} type="button" className="btn btn-ghost min-h-11 text-warning" disabled={pending} onClick={press} data-testid={`google-disconnect-${p.model.kind}`}>
        {pending ? <span className="loading loading-spinner loading-xs" aria-hidden /> : null}
        {fill(w["settings.google.disconnect"], { name: p.model.label })}
      </button>
      {refused ? (
        <p role="alert" className="text-sm text-error wrap-anywhere">
          {w["settings.google.disconnect.refused"]}
        </p>
      ) : null}
    </div>
  );
}

/** Whether the way on is a longer button, which Settings draws under the answer: beside the state it squeezes the state's words. */
const standsBelow = (p: { model: GoogleModel; empty: boolean }): boolean => ["choose", "no_match", "ended"].includes(p.model.state) || p.empty;

/** The way to another Google account, beside choosing a profile of this one. */
function Another(p: { connect: () => Promise<DialogAnswer>; words: GoogleWords }): React.JSX.Element {
  const [refused, setRefused] = useState<React.ReactNode>(null);
  const [pending, start] = useTransition();
  function press(): void {
    setRefused(null);
    start(async () => {
      const answer = await p.connect();
      if (!answer.ok) setRefused(answer.line);
    });
  }
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <button type="button" className="btn btn-soft min-h-11" disabled={pending} onClick={press} data-testid="google-another">
        {pending ? <span className="loading loading-spinner loading-xs" aria-hidden /> : null}
        {p.words["settings.google.another"]}
      </button>
      {refused === null ? null : (
        <p role="alert" className="text-sm text-error wrap-anywhere">
          {refused}
        </p>
      )}
    </div>
  );
}

/** The profiles of the connected account, none chosen for the founder. */
function Profiles(p: Props & { profiles: NonNullable<GoogleModel["profiles"]> }): React.JSX.Element {
  const held = use(p.profiles), label = p.words["settings.profile.choose.label"];
  if (held === null || held.length === 0) return <p className="text-sm wrap-anywhere">{held === null ? p.words["business.profile.unread"] : p.model.empty}</p>;
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-sm font-semibold">{label}</span>
      <select name={PROFILE_FIELD} className="select min-h-11 w-full" defaultValue={NONE} required>
        <option value={NONE} disabled />
        {held.map((profile) => (
          <option key={profile.id} value={profile.id}>
            {[profile.name, profile.town].filter((part) => part !== "").join(", ")}
          </option>
        ))}
      </select>
    </label>
  );
}

/** The one dialog of both places: it connects, asks which profile where that is left open, and once connected says what was read and disconnects. */
function GoogleDialog(p: Props & { kind: Place; empty: boolean; onDone: () => void }): React.JSX.Element {
  const { model, words: w } = p;
  const connected = model.state === "connected";
  // While a profile is still to be chosen the access is held, so nothing says it is not connected.
  const unreached = w[model.state === "choose" ? "business.profile.unread" : "settings.google.failed"];
  async function connect(): Promise<DialogAnswer> {
    const href = await connectGoogle(model.kind, p.kind).catch(() => null);
    if (href === null) return { ok: false, line: unreached };
    window.location.assign(href);
    // Pending until the page unloads, so a second press starts no second sign-in; a page restored from the back cache is live again.
    await new Promise<void>((resolve) => window.addEventListener("pageshow", () => resolve(), { once: true }));
    return { ok: false, line: null };
  }
  async function choose(form: FormData): Promise<DialogAnswer> {
    const id = String(form.get(PROFILE_FIELD) ?? NONE);
    return id !== NONE && (await chooseGoogleProfile(id).catch(() => false)) ? { ok: true } : { ok: false, line: unreached };
  }
  const below = standsBelow(p), { profiles } = model;
  const opener = model.state === "ended" ? "settings.google.again" : model.state === "no_match" || p.empty ? "settings.google.another" : "settings.google.open";
  return (
    <EditDialog
      label={model.label}
      lead={model.lead}
      testId={`google-dialog-${model.kind}`}
      words={w}
      {...(p.kind === "setup" || below ? { openerClass: "btn btn-soft btn-primary min-h-11" } : {})}
      {...(connected ? {} : model.state === "choose" ? { save: choose, verb: w["settings.profile.choose.open"], submit: w["settings.profile.choose.save"] } : { save: connect, verb: w[opener], submit: w["settings.google.connect"] })}
    >
      {model.access.map((line) => (
        <p key={line} className={CARD_LEAD}>
          {line}
        </p>
      ))}
      {profiles === undefined ? null : (
        <>
          <Suspense fallback={<span className="loading loading-spinner loading-sm" aria-hidden />}>
            <Profiles model={model} words={w} profiles={profiles} />
          </Suspense>
          <Another connect={connect} words={w} />
          <Disconnect model={model} words={w} onDone={p.onDone} />
        </>
      )}
      {connected ? (
        <>
          <p className="text-sm wrap-anywhere">{model.line ?? model.read}</p>
          <Disconnect model={model} words={w} onDone={p.onDone} />
        </>
      ) : null}
    </EditDialog>
  );
}

/** Settings › Market's line for one connection, under *Your website*. */
export function GoogleLine(p: Props): React.JSX.Element {
  const { text, empty, spot, clear } = useAnswer(p);
  const below = standsBelow({ model: p.model, empty });
  const dialog = <GoogleDialog {...p} kind="settings" empty={empty} onDone={clear} />;
  const line = useRef<HTMLSpanElement>(null), shown = useRef(p.model.state);
  // A changed state can move the dialog's button, which takes focus with it.
  useEffect(() => {
    if (shown.current === p.model.state) return;
    shown.current = p.model.state;
    if (document.activeElement === document.body) line.current?.focus();
  }, [p.model.state]);
  const state = (
    <span ref={line} tabIndex={-1} role="group" aria-label={p.model.label}>
      <State {...p} />
    </span>
  );
  return (
    <>
      <SettingLine label={p.model.label} value={{ kind: "node", text: state }} testId={`business-${p.model.kind}`} action={below ? null : dialog} />
      {text === null ? null : (
        <p ref={spot} tabIndex={-1} className="pb-2 text-sm wrap-anywhere" data-testid="google-answer">
          {text}
        </p>
      )}
      {below ? <div className="pb-2">{dialog}</div> : null}
    </>
  );
}

function GoogleRow(p: Props): React.JSX.Element {
  const { text, empty, spot, clear } = useAnswer(p);
  return (
    <li className="list-row flex min-w-0 flex-col gap-3 px-0">
      <div className="flex min-w-0 flex-col items-start gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="font-semibold wrap-anywhere">{p.model.label}</span>
            {p.model.state === "none" ? null : <State {...p} />}
          </span>
          <span className="text-sm text-base-content/70 wrap-anywhere">{p.model.lead}</span>
        </div>
        <GoogleDialog {...p} kind="setup" empty={empty} onDone={clear} />
      </div>
      {text === null ? null : (
        <div role="status" className="alert alert-soft text-sm">
          <p ref={spot} tabIndex={-1} className="min-w-0 wrap-anywhere" data-testid="google-answer">
            {text}
          </p>
        </div>
      )}
    </li>
  );
}

/** Setup's optional card: a row a connection. */
export function GoogleCard(p: { models: readonly GoogleModel[]; words: GoogleWords }): React.JSX.Element {
  const w = p.words;
  return (
    <section className="card card-border bg-base-100" data-testid="setup-google">
      <div className="card-body gap-3 p-5">
        <h2 className="text-(length:--h3)">{w["setup.google.title"]}</h2>
        <ul className="list min-w-0">
          {p.models.map((model) => (
            <GoogleRow key={model.kind} model={model} words={w} />
          ))}
        </ul>
        {p.models.every((model) => model.state === "connected") ? null : <p className="text-sm text-base-content/70 wrap-anywhere">{w["setup.google.optional"]}</p>}
      </div>
    </section>
  );
}
