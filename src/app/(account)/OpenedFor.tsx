// Every tab shares one sign-in. A page tells the browser's other tabs which account it was opened for, and a tab opened
// for another one loads again, so nothing typed there is saved to the account signed in now.
"use client";

import { useEffect, useState } from "react";
import { say } from "@/app/_toast/say";

const CHANNEL = "rk-opened-for";
/** The account a tab was opened for before it loaded again, kept in that tab alone. */
const BEFORE = "rk-opened-before";

export function OpenedFor(p: { account: string; line: string }): null {
  // Kept from the page load: a later redraw may be another account's, under what was typed for this one.
  const [{ account, line }] = useState(p);

  useEffect(() => {
    const before = sessionStorage.getItem(BEFORE);
    sessionStorage.removeItem(BEFORE);
    if (before !== null && before !== account) say(line, "bad");
  }, [account, line]);

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const tabs = new BroadcastChannel(CHANNEL);
    tabs.onmessage = (event: MessageEvent<unknown>) => {
      if (event.data === account) return;
      // Only a page load is told to the others, and it is the signed-in account's, so reloading ends once all agree.
      sessionStorage.setItem(BEFORE, account);
      window.location.reload();
    };
    tabs.postMessage(account);
    return () => tabs.close();
  }, [account]);

  return null;
}
