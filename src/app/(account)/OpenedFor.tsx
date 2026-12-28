// SPEC §3 *Who is signed in*: every tab shares one sign-in, so each write carries the account its tab was opened for.
// `src/middleware.ts` refuses one from another account before anything runs; this reloads the page and says so.
"use client";

import { useEffect, useState } from "react";
import { say } from "@/app/_toast/say";
import { OPENED_FOR_HEADER, SIGNED_IN_AS_HEADER } from "@/lib/account/identity/addresses";
import { fill } from "@/lib/presentation/copy/fill";

/** The refusal's sentence, kept across the reload in this tab alone. */
const REFUSED = "rk-other-account";

export function OpenedFor(p: { account: string | null; line: string }): null {
  // Kept from the page load: a later redraw may be another account's, under what was typed for this one.
  const [account] = useState(p.account);
  const { line } = p;

  useEffect(() => {
    const refused = sessionStorage.getItem(REFUSED);
    if (refused === null) return;
    sessionStorage.removeItem(REFUSED);
    say(refused, "bad");
  }, []);

  useEffect(() => {
    if (account === null) return;
    // On `fetch` itself, the one call every Server Function and form here makes, so no control can leave it out.
    const plain = window.fetch;
    window.fetch = async (input, init) => {
      if (init?.method !== "POST" || typeof input !== "string" || !input.startsWith("/")) return plain(input, init);
      const headers = new Headers(init.headers);
      headers.set(OPENED_FOR_HEADER, account);
      const response = await plain(input, { ...init, headers });
      const signedInAs = response.headers.get(SIGNED_IN_AS_HEADER);
      if (signedInAs === null) return response;
      sessionStorage.setItem(REFUSED, fill(line, { email: decodeURIComponent(signedInAs) }));
      window.location.reload();
      // The press stays pending until the page unloads, so no second answer is drawn.
      return new Promise<never>(() => {});
    };
    return () => {
      window.fetch = plain;
    };
  }, [account, line]);

  return null;
}
