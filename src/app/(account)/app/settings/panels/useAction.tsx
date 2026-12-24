// BUILD §4.7 — the one way a control on this screen runs one of the seven.
//
// Every action panel needs the same three lines: call the declared interface,
// keep what it answered, and render a written line for the arms that have
// something to say. Writing them three times is how two of the three end up
// swallowing an outcome, so they are written once.
//
// `elsewhere` navigates, because REQ-097 c1's billing surface is somewhere the
// customer is handed to rather than something ReachKit reports about; `here`
// has nothing to add, because a completed action shows itself in the state of
// the screen it completed on. `unreachable` is the one the
// customer is told about in writing, and both sentences are the owner's.
//
// **`unreachable` is REQ-097 criterion 6, and it is three statements, not
// one** — that billing cannot be reached, that they may try again, and one
// way to reach a person. Three keys, so the owner can write each of them.
// The line is rendered on the screen the customer was already on: no
// navigation happens on this arm, so nothing about their plan, their account
// or their session is touched.
"use client";

import { useCallback, useState, useSyncExternalStore, useTransition } from "react";
import { say } from "@/app/_toast/say";
import { SIGNIN_PATH } from "@/lib/account/identity/addresses";
import { SETTINGS_ACTIONS, type ActionOutcome } from "../actions";
import { UNREACHABLE_BILLING_KEYS } from "../billing";
import type { ActionKey } from "../settable";
import type { ActionWords } from "../words";

export interface ActionRunner {
  run: (key: ActionKey) => void;
  /** Issue 1196: the action whose press is pending, or `null`. Its button
   *  spins and every action button is disabled until it answers. */
  pending: ActionKey | null;
  /** The written line for the last outcome, or `null` — either because
   *  nothing has been pressed, or because the owner has not written the
   *  sentence that arm needs. */
  line: string | null;
}

type Outcome = ActionOutcome | "failed" | "not-sent" | "saved";

// Shared by every control on the screen: leaving the page ends a download, whichever button began it.
let downloads = 0;
const watchers = new Set<() => void>();
function count(by: 1 | -1): void {
  downloads += by;
  for (const changed of watchers) changed();
}
function watch(changed: () => void): () => void {
  watchers.add(changed);
  return () => watchers.delete(changed);
}
/** Whether a download is still running. */
export const useDownloading = (): boolean => useSyncExternalStore(watch, () => downloads > 0, () => false);

/** A stalled download ends here, so deleting opens again. */
const DOWNLOAD_LIMIT_MS = 150_000;

/** Saves a file without leaving the screen, so a failure is a line beside its button and not a page of its own. */
async function download(href: string): Promise<Outcome | null> {
  const response = await fetch(href, { signal: AbortSignal.timeout(DOWNLOAD_LIMIT_MS) });
  if (response.status === 401 || response.redirected) {
    window.location.assign(SIGNIN_PATH);
    return null;
  }
  if (!response.ok) return "not-sent";
  const file = document.createElement("a");
  file.href = URL.createObjectURL(await response.blob());
  file.download = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "";
  file.click();
  return "saved";
}

/** REQ-097 c6's three statements, as one line, with the owner-owed ones
 *  dropped rather than rendered as a gap — the same shape the Billing
 *  card's price row uses. */
function lineFor(outcome: Outcome | null, words: ActionWords): string | null {
  if (outcome === null) return null;
  if (outcome === "failed") return words["settings.answer.could-not-ask"];
  if (outcome === "saved") return words["export.saved"];
  if (outcome === "not-sent") return words["export.failed"];
  if (outcome.done === "unreachable") return UNREACHABLE_BILLING_KEYS.map((key) => words[key]).join(" ");
  return null;
}

export function useAction(words: ActionWords): ActionRunner {
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [busy, startRunning] = useTransition();
  const [pressed, setPressed] = useState<ActionKey | null>(null);

  const run = useCallback((key: ActionKey) => {
    setPressed(key);
    // Before the transition, which would hold the old line until the new answer.
    setOutcome(null);
    startRunning(async () => {
      const result = await SETTINGS_ACTIONS[key]().catch((): "failed" => "failed");
      if (result !== "failed" && result.done === "elsewhere" && result.href.startsWith("/api/")) {
        count(1);
        setOutcome(await download(result.href).catch(() => "not-sent" as const).finally(() => count(-1)));
        return;
      }
      if (result !== "failed" && result.done === "elsewhere") {
        window.location.assign(result.href);
        // Leaving for Stripe: the press stays pending until the page unloads, so a second press opens no spare session.
        // A page restored from the back cache is live again.
        if (new URL(result.href, window.location.href).origin !== window.location.origin) await new Promise<void>((resolve) => window.addEventListener("pageshow", () => resolve(), { once: true }));
        return;
      }
      // Issue 1196: a plan resumed in place answers, rather than settling
      // silently.
      if (result !== "failed" && result.done === "here" && key === "resume") {
        say(words["settings.billing.resumed"], "ok");
      }
      setOutcome(result);
    });
  }, [words]);

  return { run, pending: busy ? pressed : null, line: lineFor(outcome, words) };
}
