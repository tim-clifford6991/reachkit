// BUILD §4.7 — the Danger Zone: two actions, each opening one dialog. Step 1 states what happens, takes the export
// (REQ-079 c3) and the typed words (c2); deleting then asks "Are You Sure?" in the same dialog before anything runs.
// The words are the registry's, compared again on the server, so this check arms a control and guards nothing alone.
"use client";

import type React from "react";
import { X } from "lucide-react";
import { Linked } from "../Linked";
import { CARD, CARD_BODY, CARD_LEAD, CARD_TITLE, DIALOG_BOX, TARGET } from "../frame";
import { useEffect, useRef, useState, useTransition } from "react";
import { ERASURE_DAYS, GUARANTEE_DAYS } from "@/lib/config/constants";
import { sleep } from "@/lib/config/sleep";
import { fill } from "@/lib/presentation/copy/fill";
import { useAction } from "./useAction";
import { useWritable } from "../../_shell/writable";
import type { ActionKey } from "../settable";
import { SETTINGS_TAB_HREF } from "../tabs";
import { handoverState, runDangerAction } from "../danger-actions";
import {
  CONFIRM_WORD_KEY,
  canConfirm,
  matchesConfirmWord,
  type DangerActionKey,
  type DangerOutcome,
  type HandoverState,
} from "../danger-state";
import type { DangerWords } from "../words";

/** How long the step keeps re-reading the stamp after a press: a large archive streams for a while. */
const HANDOVER_POLL_MS = 1000;
const HANDOVER_POLL_TRIES = 180;

/** Re-reads the stamp until the download has finished, because the press only starts it. */
async function waitForHandover(action: DangerActionKey): Promise<HandoverState> {
  for (let i = 0; i < HANDOVER_POLL_TRIES; i++) {
    await sleep(HANDOVER_POLL_MS);
    const state = await handoverState(action).catch(() => ({ taken: false }));
    if (state.taken) return state;
  }
  return { taken: false };
}

/** What deleting does, said in the "Are you sure?" step before anything runs. */
const SURE_LINES = [
  "danger.delete-account.sure.hosted",
  "danger.delete-account.sure.plan",
  "danger.delete-account.sure.closed",
  "danger.delete-account.sure.kept",
  "danger.delete-account.sure.erased",
] as const satisfies readonly (keyof DangerWords)[];
const DAYS = { days: String(ERASURE_DAYS), guaranteeDays: String(GUARANTEE_DAYS) };

const DANGER: readonly { action: Extract<ActionKey, "unpublish_all" | "delete_account">; label: keyof DangerWords; consequence: keyof DangerWords }[] = [
  {
    action: "unpublish_all",
    label: "danger.unpublish-all",
    consequence: "danger.unpublish-all.consequence",
  },
  {
    action: "delete_account",
    label: "danger.delete-account",
    consequence: "danger.delete-account.consequence",
  },
];

/** `site` is false before setup is finished: nothing can be paused or taken down yet, so only deleting is offered. */
export function DangerZone(p: { words: DangerWords; site: boolean }): React.JSX.Element | null {
  const w = p.words;
  const action = useAction(w);
  if (!useWritable()) return null;
  const rows = p.site ? DANGER : DANGER.flatMap((row) => (row.action === "delete_account" ? [{ ...row, consequence: "danger.delete-account.consequence.no-site" as const }] : []));

  return (
    <section className={CARD} data-testid="settings-danger">
      <div className={CARD_BODY}>
        <div className="flex min-w-0 flex-col">
          <h2 className={CARD_TITLE}>{w["danger.zone.title"]}</h2>
          {p.site ? <p className={CARD_LEAD}>{w["danger.zone.lead"]}</p> : null}
        </div>
        {p.site ? (
          <p className="min-w-0 text-sm wrap-anywhere" data-testid="danger-pause-line">
            <Linked sentence={w["danger.pause.line"]} word={w["danger.pause.link"]} href={SETTINGS_TAB_HREF.pages} />
          </p>
        ) : null}
        <div className="flex min-w-0 flex-wrap gap-2 pt-1">
          {rows.map((row) => (
            <DangerStep key={row.action} row={row} action={action} words={w} site={p.site} />
          ))}
        </div>
        {action.line === null ? null : <p className={CARD_LEAD}>{action.line}</p>}
      </div>
    </section>
  );
}

/**
 * One action's dialog. A component of its own so each holds its own typed word and its own reading of the
 * handover: two open at once could otherwise confirm each other's action.
 */
function DangerStep(p: {
  row: (typeof DANGER)[number];
  action: ReturnType<typeof useAction>;
  words: DangerWords;
  site: boolean;
}): React.JSX.Element {
  const w = p.words;
  const [running, startRunning] = useTransition();
  const [typed, setTyped] = useState("");
  const [handover, setHandover] = useState<HandoverState>({ taken: false });
  const [sure, setSure] = useState(false);
  // Never the delete arm: that one navigates, because the account it belonged to is gone.
  const [outcome, setOutcome] = useState<RenderedOutcome | null>(null);

  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const consequence = fill(w[p.row.consequence], DAYS);
  const word = w[CONFIRM_WORD_KEY[p.row.action]];
  const armed = matchesConfirmWord(p.row.action, typed, word);
  const id = `danger-${p.row.action}`;

  // Step 2 opens on Keep, so a stray Enter keeps the account.
  useEffect(() => {
    if (sure) keep.current?.focus();
  }, [sure]);

  const run = (): void => {
    startRunning(async () => {
      const result = await runDangerAction(p.row.action, typed);
      if (result.ran && result.action === "delete_account") {
        window.location.assign(result.href);
        return;
      }
      // A run spends the ticket and a refusal asks for a fresh one, so the download is offered again.
      if (result.lineKey !== "danger.type-to-confirm") setHandover({ taken: false });
      setSure(false);
      setOutcome(result);
    });
  };

  return (
    <span className="flex min-w-0" data-testid={`action-${p.row.action}`}>
      <button ref={opener} type="button" className={`btn btn-error ${TARGET}`} aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        {w[p.row.label]}
      </button>
      {/* Esc, the backdrop and Keep close it and run nothing. */}
      <dialog
        ref={dialog}
        className="modal"
        role={sure ? "alertdialog" : "dialog"}
        aria-labelledby={`${id}-title`}
        {...(sure ? { "aria-describedby": `${id}-sure` } : {})}
        onClose={() => {
          setSure(false);
          opener.current?.focus();
        }}
        data-testid={id}
      >
        {sure ? (
          <div className={DIALOG_BOX} data-testid="danger-sure">
            <h3 id={`${id}-title`} className="font-semibold">{w["danger.delete-account.sure.title"]}</h3>
            <ul id={`${id}-sure`} className="flex list-disc flex-col gap-1 ps-5 text-sm wrap-anywhere">
              {SURE_LINES.filter((key) => p.site || key !== "danger.delete-account.sure.hosted").map((key) => <li key={key}>{fill(w[key], DAYS)}</li>)}
            </ul>
            <div className="modal-action mt-0 flex-wrap">
              <button ref={keep} type="button" className="btn btn-soft min-h-11" disabled={running} onClick={() => dialog.current?.close()}>
                {w["danger.delete-account.keep"]}
              </button>
              <button type="button" className="btn btn-error min-h-11" disabled={running} onClick={run}>
                {running ? <span className="loading loading-spinner loading-xs" aria-hidden /> : null}
                {w[p.row.label]}
              </button>
            </div>
          </div>
        ) : (
          <div className={DIALOG_BOX}>
            <div className="flex min-w-0 items-start gap-2">
              <h3 id={`${id}-title`} className="min-w-0 grow font-semibold wrap-anywhere">{w[p.row.label]}</h3>
              <button type="button" className="btn btn-ghost btn-square -my-2.5 size-11 shrink-0" aria-label={w["settings.close"]} onClick={() => dialog.current?.close()}>
                <X size={16} strokeWidth={1.75} aria-hidden />
              </button>
            </div>
            <p className="text-sm wrap-anywhere" data-testid={`consequence-${p.row.action}`}>{consequence}</p>

            {/* Gate 1, the export, re-read from the ticket rather than assumed from the press. */}
            <div className="flex min-w-0 flex-wrap items-center gap-2" data-testid={`export-${p.row.action}`}>
              <span className={CARD_LEAD}>{handover.taken ? w["danger.export-taken"] : w["danger.export-take"]}</span>
              {handover.taken ? null : (
                <button
                  type="button"
                  className="btn btn-soft btn-primary min-h-11"
                  onClick={() => {
                    p.action.run(p.row.action);
                    void waitForHandover(p.row.action).then(setHandover);
                  }}
                >
                  {w["settings.content.export"]}
                </button>
              )}
            </div>

            {/* Gate 2, the typed words. */}
            <div className="flex min-w-0 flex-col gap-2" data-testid={`confirm-word-${p.row.action}`}>
              <label htmlFor={`confirm-field-${p.row.action}`} className="text-sm font-semibold">
                {fill(w["danger.type-to-confirm"], { word })}
              </label>
              <input id={`confirm-field-${p.row.action}`} className="input min-h-11 w-full min-w-0" value={typed} onChange={(e) => setTyped(e.target.value)} />
            </div>

            {outcome === null ? null : <DangerLine outcome={outcome} words={w} />}

            <div className="modal-action mt-0 flex-wrap" data-testid={`confirm-${p.row.action}`}>
              <button type="button" className="btn btn-ghost min-h-11" onClick={() => dialog.current?.close()}>
                {w["settings.cancel-edit"]}
              </button>
              <button
                type="button"
                className="btn btn-error min-h-11"
                disabled={!canConfirm(handover, armed) || running}
                onClick={() => (p.row.action === "delete_account" ? setSure(true) : run())}
              >
                {running ? <span className="loading loading-spinner loading-xs" aria-hidden /> : null}
                {w[p.row.label]}
              </button>
            </div>
          </div>
        )}
        <form method="dialog" className="modal-backdrop">
          <button tabIndex={-1} aria-hidden="true">{w["settings.close"]}</button>
        </form>
      </dialog>
    </span>
  );
}

/** What the run left behind, as the keys the engine named. No sentence is
 *  composed here and no count is derived: `takenDown` is the run's own. */
type RenderedOutcome = Exclude<DangerOutcome, { action: "delete_account" }>;

function DangerLine(p: { outcome: RenderedOutcome; words: DangerWords }): React.JSX.Element {
  const w = p.words;
  const line = w[p.outcome.lineKey];
  return (
    <div className="flex min-w-0 flex-col gap-1" role="status" data-testid="danger-outcome">
      <p className="text-xs text-base-content/70 wrap-anywhere">{line}</p>
      {p.outcome.ran ? (
        <>
          <p className="text-xs text-base-content/70 wrap-anywhere">
            {fill(w["danger.taken-down-count"], { pages: String(p.outcome.takenDown) })}
          </p>
          {p.outcome.stillLive.length === 0 ? null : (
            <ul className="flex min-w-0 flex-col gap-1" data-testid="danger-still-live">
              {p.outcome.stillLive.flatMap((destination) =>
                destination.liveUrls.map((url) => (
                  <li key={url} className="num text-xs text-base-content/70 wrap-anywhere">
                    {url}
                  </li>
                ))
              )}
            </ul>
          )}
        </>
      ) : (
        <p className="text-xs text-base-content/70 wrap-anywhere">{w["danger.nothing-changed"]}</p>
      )}
    </div>
  );
}
