"use client";

import { useEffect } from "react";

/** Brings the card the address names back into view as each card of the tab is drawn: a link is followed while the tab still
 *  shows its skeleton, where the router finds no anchor, and a card that loads later pushes the ones below it down. */
export function useLanding(): void {
  useEffect(() => {
    if (window.location.hash !== "") document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, []);
}
