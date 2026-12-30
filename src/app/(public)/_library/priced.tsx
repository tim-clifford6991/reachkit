// A public page's text with the day's price in it, turned by the reader's clock at the sale's end.
import type React from "react";
import { launchState, priceAt } from "@/lib/account/offer/launch";
import { now } from "@/lib/config/now";
import { ByLaunch } from "../_chrome/launch-leaf";
import { PRICE_SLOT } from "./product";

/** `text` with its price slot filled for each side of the sale's end; text with no slot stays as it is. */
export function priced(text: string): React.ReactNode {
  if (!text.includes(PRICE_SLOT)) return text;
  const served = launchState(now());
  const at = (ms: number): string => text.replaceAll(PRICE_SLOT, priceAt(new Date(ms)));
  return <ByLaunch served={served} launch={at(served.ends - 1)} after={at(served.ends)} />;
}
