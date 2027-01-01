// BUILD §12 · §4.7 — the three toggles over the recurring mails (BUILD §4.7, "Notifications (3
// toggles)"), and the one question the send seam asks. They stop only their own kinds: with all
// three off, sign-in, account and setup mails still arrive. Keyed by user, with no path to the address-wide suppression store.
import { TOGGLE_KINDS, type MailKind, type NotifyKind } from "../kinds";
import { firstMondayMailSent, prefsFrom, readStored, writeStoredKey } from "./store";

export type NotifyPrefs = Readonly<Record<NotifyKind, boolean>>;

/** An absent key reads as on (`draft-ready`: until the first Monday mail). A failed read throws rather than show a setting never chosen;
 *  `stoppedByPreference()` asks the store directly, since it must not throw. */
export async function readNotifyPrefs(userId: string): Promise<NotifyPrefs> {
  const stored = await readStored(userId);
  if (!stored.readable) {
    throw new Error(`readNotifyPrefs: could not read notification settings (${stored.reason}).`);
  }
  return prefsFrom(stored.stored, await firstMondayMailSent(userId));
}

/** Writes one key. It enqueues nothing: a mail missed while off is never sent later, and no queue or catch-up path exists to send it. */
export async function setNotifyPref(a: {
  userId: string;
  kind: NotifyKind;
  on: boolean;
}): Promise<NotifyPrefs> {
  const stored = await readStored(a.userId);
  if (!stored.readable) {
    throw new Error(`setNotifyPref: could not read notification settings (${stored.reason}).`);
  }
  const result = await writeStoredKey({ userId: a.userId, kind: a.kind, on: a.on, stored: stored.stored });
  if (!result.written) {
    throw new Error("setNotifyPref: could not write notification settings.");
  }
  return prefsFrom({ ...stored.stored, [a.kind]: a.on }, await firstMondayMailSent(a.userId));
}

/** The seam's question immediately before the vendor call. `'unreadable'` is not `'send'`: mailing on our outage spends the customer's trust.
 *  A kind outside `TOGGLE_KINDS` answers `'send'` without touching the store, so the toggles cannot reach sign-in even with the database down. */
export async function stoppedByPreference(a: {
  userId: string;
  kind: MailKind;
  /** The mail tells of the customer's first page, which only their own choice stops. */
  firstPage?: boolean;
}): Promise<"send" | "stopped" | "unreadable"> {
  const kind = TOGGLE_KINDS.find((each) => each === a.kind);
  if (kind === undefined) return "send";
  const stored = await readStored(a.userId);
  if (!stored.readable) return "unreadable";
  // Only the page-ready mail's default changes with the first Monday mail, so no other kind asks for it.
  const mondayMailSent = kind === "draft-ready" && a.firstPage !== true && (await firstMondayMailSent(a.userId));
  return prefsFrom(stored.stored, mondayMailSent)[kind] ? "send" : "stopped";
}
