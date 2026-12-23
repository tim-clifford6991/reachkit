// BUILD §12 · §4.7 — the three notification switches on `users.notify jsonb` (default `{}`), keyed by user, never the suppression store (ADR-042).
// Sparse: an absent key reads as on, since never toggled is not switched off. `draft-ready` is on until the first Monday mail, then off
// (docs/SPEC.md §8 Page-ready until the first Monday mail). A failed read is its own outcome, never `{}`, or a customer who switched a mail off would be mailed.
// `dbAdmin()`, not `db()`: the anon client carries no JWT, so `users_select_own` matches nothing. Both callers are server-side with the
// user already authenticated, one inside a job with no request.
import { dbAdmin, type Json } from "@/lib/db";
import type { NotifyKind, NotifyPrefs } from "./index";

/** `'unreadable'` covers a query error and a missing user row: the choice is unknown, which is not "chose nothing". */
export type StoredPrefs =
  | { readable: true; stored: Readonly<Record<string, unknown>> }
  | { readable: false; reason: "error" | "absent" };

export async function readStored(userId: string): Promise<StoredPrefs> {
  const { data, error } = await dbAdmin()
    .from("users")
    .select("notify")
    .eq("id", userId)
    .limit(1);

  if (error) return { readable: false, reason: "error" };
  const row = data?.[0];
  if (row === undefined) return { readable: false, reason: "absent" };
  const stored = row.notify;
  if (stored === null || typeof stored !== "object") return { readable: true, stored: {} };
  return { readable: true, stored: stored as Record<string, unknown> };
}

/** Writes one key back in the whole object (no partial `jsonb` update here), safe after the read above for a customer editing their own row. */
export async function writeStoredKey(a: {
  userId: string;
  kind: NotifyKind;
  on: boolean;
  stored: Readonly<Record<string, unknown>>;
}): Promise<{ written: true } | { written: false }> {
  const next = { ...a.stored, [a.kind]: a.on };
  const { error } = await dbAdmin()
    .from("users")
    .update({ notify: next as NonNullable<Json> })
    .eq("id", a.userId);
  return error ? { written: false } : { written: true };
}

/** Whether any of the user's sites has had its Monday mail (`scans.digest_sent_at`). A failed read is `false`: one extra mail costs less than a guess. */
export async function firstMondayMailSent(userId: string): Promise<boolean> {
  try {
    const client = dbAdmin();
    const sites = await client.from("sites").select("id").eq("user_id", userId);
    const ids = (sites.data ?? []).map((site) => site.id);
    if (sites.error || ids.length === 0) return false;
    const weeks = await client
      .from("scans")
      .select("id")
      .in("site_id", ids)
      .not("digest_sent_at", "is", null)
      .limit(1);
    return !weeks.error && (weeks.data ?? []).length > 0;
  } catch {
    return false;
  }
}

/** The sparse object as the total one callers want, and the only place this defaulting happens. */
export function prefsFrom(
  stored: Readonly<Record<string, unknown>>,
  kinds: readonly NotifyKind[],
  mondayMailSent = false
): NotifyPrefs {
  const out = {} as Record<NotifyKind, boolean>;
  for (const kind of kinds) {
    const chosen = stored[kind];
    out[kind] = typeof chosen === "boolean" ? chosen : !(kind === "draft-ready" && mondayMailSent);
  }
  return Object.freeze(out);
}
