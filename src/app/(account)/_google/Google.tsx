// SPEC §5 *Google Search Console*: one connection, drawn as Settings' line and as a row of setup's optional card, with the same
// states, words and dialog. daisyUI in place.
"use client";

import type React from "react";
import { useEffect, useRef, useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { say } from "@/app/_toast/say";
import { fill } from "@/lib/presentation/copy/fill";
import { EditDialog, type DialogAnswer } from "../app/settings/EditDialog";
import { CARD_LEAD } from "../app/settings/frame";
import { SettingLine } from "../app/settings/panels/SettingRow";
import { connectGoogle, disconnectGoogle } from "./actions";
import type { GoogleModel } from "./provider";
import type { GoogleWords } from "./words";

type Place = "setup" | "settings";
interface Props {
  model: GoogleModel;
  words: GoogleWords;
}

/** The answers that stand for one press alone; the rest are the stored state's own words. */
const PASSING = { empty: "settings.google.empty", declined: "settings.google.declined", failed: "settings.google.failed" } as const satisfies Record<string, keyof GoogleWords>;
const isPassing = (answer: string | null): answer is keyof typeof PASSING => answer !== null && Object.hasOwn(PASSING, answer);

/** What Google's return says: kept while the screen stands, taken out of the address so the next visit does not say it, and
 *  focused, since a live region already on the page at load is not read out. */
function useAnswer({ model, words }: Props): { text: string | null; empty: boolean; spot: React.RefObject<HTMLParagraphElement | null>; clear: () => void } {
  const asked = useSearchParams().get("google");
  const [answer, setAnswer] = useState(asked);
  const spot = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (asked === null) return;
    spot.current?.focus();
    const url = new URL(window.location.href);
    url.searchParams.delete("google");
    window.history.replaceState(null, "", url);
  }, [asked]);
  const waiting = model.state !== "connected" && isPassing(answer);
  const text = waiting ? words[PASSING[answer]] : answer === "connected" && model.state === "connected" ? model.read : model.line;
  return { text, empty: waiting && answer === "empty", spot, clear: () => setAnswer(null) };
}

function State({ model, words: w }: Props): React.JSX.Element {
  if (model.state === "connected") return <span className="badge badge-soft badge-sm badge-success">{w["settings.google.state.connected"]}</span>;
  if (model.state === "ended") return <span className="badge badge-soft badge-sm badge-warning">{w["settings.google.state.ended"]}</span>;
  return <span className="text-sm text-base-content/70">{w["settings.google.state.none"]}</span>;
}

function Disconnect(p: { words: GoogleWords; onDone: () => void }): React.JSX.Element {
  const w = p.words;
  const button = useRef<HTMLButtonElement>(null);
  const [refused, setRefused] = useState(false);
  const [pending, start] = useTransition();
  function press(): void {
    setRefused(false);
    start(async () => {
      const gone = await disconnectGoogle().catch(() => false);
      if (!gone) return setRefused(true);
      button.current?.closest("dialog")?.close();
      say(w["settings.google.disconnected"], "ok");
      p.onDone();
    });
  }
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <p className={CARD_LEAD}>{w["settings.google.disconnect.line"]}</p>
      <button ref={button} type="button" className="btn btn-ghost min-h-11 text-warning" disabled={pending} onClick={press} data-testid="google-disconnect">
        {pending ? <span className="loading loading-spinner loading-xs" aria-hidden /> : null}
        {fill(w["settings.google.disconnect"], { name: w["settings.google.label"] })}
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
const standsBelow = (p: { model: GoogleModel; empty: boolean }): boolean => p.model.state === "no_match" || p.model.state === "ended" || p.empty;

/** The one dialog of both places: it connects, and once connected says what was read and disconnects. */
function GoogleDialog(p: Props & { kind: Place; empty: boolean; onDone: () => void }): React.JSX.Element {
  const { model, words: w } = p;
  const connected = model.state === "connected";
  async function connect(): Promise<DialogAnswer> {
    const href = await connectGoogle(p.kind).catch(() => null);
    if (href === null) return { ok: false, line: w["settings.google.failed"] };
    window.location.assign(href);
    // Pending until the page unloads, so a second press starts no second sign-in; a page restored from the back cache is live again.
    await new Promise<void>((resolve) => window.addEventListener("pageshow", () => resolve(), { once: true }));
    return { ok: false, line: null };
  }
  const below = standsBelow(p);
  const opener = model.state === "ended" ? "settings.google.again" : model.state === "no_match" || p.empty ? "settings.google.another" : "settings.google.open";
  return (
    <EditDialog
      label={w["settings.google.label"]}
      lead={w["settings.google.lead"]}
      testId="google-dialog"
      words={w}
      {...(p.kind === "setup" || below ? { openerClass: "btn btn-soft btn-primary min-h-11" } : {})}
      {...(connected ? {} : { save: connect, verb: w[opener], submit: w["settings.google.connect"] })}
    >
      <p className={CARD_LEAD}>{fill(w["settings.google.access"], { domain: model.domain })}</p>
      {connected ? (
        <>
          <p className="text-sm wrap-anywhere">{model.line ?? model.read}</p>
          <Disconnect words={w} onDone={p.onDone} />
        </>
      ) : null}
    </EditDialog>
  );
}

/** Settings › Market's line, under *Your website*. */
export function GoogleLine(p: Props): React.JSX.Element {
  const { text, empty, spot, clear } = useAnswer(p);
  const below = standsBelow({ model: p.model, empty });
  const dialog = <GoogleDialog {...p} kind="settings" empty={empty} onDone={clear} />;
  return (
    <>
      <SettingLine label={p.words["settings.google.label"]} value={{ kind: "node", text: <State {...p} /> }} testId="business-google" action={below ? null : dialog} />
      {text === null ? null : (
        <p ref={spot} tabIndex={-1} className="pb-2 text-sm wrap-anywhere" data-testid="google-answer">
          {text}
        </p>
      )}
      {below ? <div className="pb-2">{dialog}</div> : null}
    </>
  );
}

/** Setup's optional card: a row a connection. */
export function GoogleCard(p: Props): React.JSX.Element {
  const w = p.words;
  const { text, empty, spot, clear } = useAnswer(p);
  return (
    <section className="card card-border bg-base-100" data-testid="setup-google">
      <div className="card-body gap-3 p-5">
        <h2 className="text-(length:--h3)">{w["setup.google.title"]}</h2>
        <ul className="list min-w-0">
          <li className="list-row flex min-w-0 flex-col gap-3 px-0">
            <div className="flex min-w-0 flex-col items-start gap-3 md:flex-row md:items-center md:justify-between">
              <div className="flex min-w-0 flex-col gap-1">
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="font-semibold wrap-anywhere">{w["settings.google.label"]}</span>
                  {p.model.state === "none" ? null : <State {...p} />}
                </span>
                <span className="text-sm text-base-content/70 wrap-anywhere">{w["settings.google.lead"]}</span>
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
        </ul>
        {p.model.state === "connected" ? null : <p className="text-sm text-base-content/70 wrap-anywhere">{w["setup.google.optional"]}</p>}
      </div>
    </section>
  );
}
