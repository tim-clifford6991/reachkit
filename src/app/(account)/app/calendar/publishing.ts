// SPEC §7 — the customer's two writes on a page that has not gone live, as the screens ask for them: both are edges of
// §9's state machine and reach `transition()` through the Server Functions in `./publishing-actions`.
//
// **A refusal is a value, not a rejection**, so a press always answers.
import type { State } from "@/lib/publish/types";
import { putLiveDraft, stopDraft } from "./publishing-actions";

/** `stop` takes the page off its day; `putLive` takes a page that waits for its customer into review. Editing is a text
 *  write on the draft, and `in_review → approved` is the system's edge alone. */
export type PublishingCommand = "stop" | "putLive";

/** The state each command asks for, which a screen draws while the write is in flight. */
export const COMMAND_TARGET: Readonly<Record<PublishingCommand, State>> = Object.freeze({
  stop: "skipped",
  putLive: "in_review",
});

/** `refused` is the machine's own word, for a log: a screen says its own written line. */
export type PublishingOutcome = { ok: true } | { ok: false; refused: string };

/** One press. A call that never reached the server did not happen either, so it is a refusal too. */
export async function ask(command: PublishingCommand, draftId: string): Promise<PublishingOutcome> {
  try {
    const refused = await (command === "stop" ? stopDraft(draftId) : putLiveDraft(draftId));
    return refused === null ? { ok: true } : { ok: false, refused };
  } catch {
    return { ok: false, refused: "unreachable" };
  }
}
