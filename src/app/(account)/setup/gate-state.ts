// BUILD §4.3 — which account is asking the incomplete-setup gate, and how
// far through setup it is.
//
// The half of the gate that reads. `gate.ts` decides — purely, with no
// clock, no database and no session — and this file is the one place the
// two facts that decision needs are fetched: who is asking, and whether
// their `sites.setup_completed_at` is set.
//
// **This file is Node-only, and that is the point of it being a separate
// file.** `pageSession()` pulls `next/headers` and the Supabase Auth
// client, and the store below pulls `dbAdmin()`. `src/middleware.ts` is
// bundled for the Edge runtime and imports `gate.ts` for one header name;
// keeping the reads here means that import can never drag any of them into
// the Edge bundle. The enforcement point that does import this file is
// `src/app/(account)/layout.tsx`, a server component on Node.
//
// **One predicate, `progressOf`.** The site row arrives with the session's
// one read, and `progressOf` is the mapping `readProgress` uses too, so the
// gate, the setup screen and `completeSetup` cannot disagree about whether
// setup is done.
//
// **Unreadable is `null`, not "incomplete".** A session that names nobody,
// a site row provisioning has not written, a database that will not answer
// — none of those is a statement about how far through setup a founder is,
// and `setupRedirectFor` lets a `null` through. Failing the other way
// would put every signed-in customer on `/setup` the moment a read failed,
// including the ones who finished months ago, and `/setup`'s own reads
// would be failing too. It is the same fail-open convention
// `src/middleware.ts` uses for the one read it makes.
import { pageAccount } from "@/lib/account/identity";
import { progressOf } from "./_setup/store";
import type { SetupProgressState } from "./submit";

/** The seam the layout reads through, and the one tests drive the gate
 *  with — a whole database and a signed cookie are not what a redirect
 *  matrix is about. It takes no request: `pageAccount()` reads the
 *  cookie jar of the request it is already inside. */
export type SetupGateReader = () => Promise<SetupProgressState | null>;

const sessionBacked: SetupGateReader = async () => {
  try {
    const account = await pageAccount();
    // No site row yet (provisioning has not run, §13) is "not knowable", not
    // "unfinished": `/setup`'s own read would fail on the same row.
    return account?.site ? progressOf(account.site) : null;
  } catch {
    // `pageAccount()` is a database read, and it fails the same way.
    return null;
  }
};

let reader: SetupGateReader = sessionBacked;

export function setSetupGateReader(next: SetupGateReader): void {
  reader = next;
}

export function resetSetupGateReader(): void {
  reader = sessionBacked;
}

export async function readSetupGateState(): Promise<SetupProgressState | null> {
  return reader();
}
