// SPEC §1 Landing order: the launch offer line above the header, on the selling pages only; none once the launch has ended.
import type React from "react";
import { SETUP_MINUTES } from "@/lib/config/constants";
import { launchState } from "@/lib/account/offer/launch";
import { now } from "@/lib/config/now";
import { copy } from "@/lib/presentation/copy";
import { OfferLineLeaf } from "./OfferLineLeaf";
import { lineWords } from "./offer-sentence";

/** `pitch` draws the setup promise from `sm`; `see` links to Pricing. A static page carries the arm it was built in. */
export function OfferLine(p: { pitch: boolean; see: boolean }): React.JSX.Element | null {
  const served = launchState(now());
  if (served.arm === "after") return null;
  return (
    <OfferLineLeaf
      served={served}
      said={lineWords()}
      words={{
        label: copy("offer.banner.label"),
        pitch: p.pitch ? [copy("offer.banner.promise", { minutes: String(SETUP_MINUTES) })] : [],
        see: p.see ? copy("offer.banner.see") : null,
      }}
    />
  );
}
