// SPEC §1 and DESIGN *One offer component*: the offer banner above the header on every public page, in every phase.
import type React from "react";
import { LEFT_SLOT, offerSlots, SALES } from "@/lib/account/offer/launch";
import { now } from "@/lib/config/now";
import { turned } from "@/lib/free-page/turn";
import { copy } from "@/lib/presentation/copy";
import { OfferBannerLeaf, type BannerWords } from "./OfferBannerLeaf";

/** Every phase's words, written here so the leaf can turn at a boundary without a request or a copy key. */
function bannerWords(): BannerWords {
  const sales = SALES.map((sale) => {
    // The sale's last moment, so the banner never says another sale's price or date.
    const s = offerSlots(new Date(sale.ends - 1));
    return { phase: sale.phase, ends: sale.ends, endsOn: copy("offer.banner.ends-on", s), price: copy("offer.banner.line", s) };
  });
  return {
    label: copy("offer.banner.label"),
    sales,
    left: copy("offer.banner.left", { left: LEFT_SLOT }),
    lead: copy("offer.banner.lead"),
    claim: copy("offer.banner.claim"),
    standing: turned("offer.banner.standing"),
    scan: turned("landing.submit.label"),
  };
}

/** The static HTML carries the phase at build; the leaf corrects it on mount and at each boundary. */
export function OfferBanner(): React.JSX.Element {
  return <OfferBannerLeaf builtAt={now().getTime()} words={bannerWords()} />;
}
