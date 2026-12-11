// SPEC §1 and DESIGN *One offer component*: the offer banner above the header on every public page, in every phase.
import type React from "react";
import { LIST_PRICE_EUR_CENTS, OFFER_PLACES } from "@/lib/config/constants";
import { euros, LEFT_SLOT, offerSlots, priceAt, SALES } from "@/lib/account/offer/launch";
import { copy } from "@/lib/presentation/copy";
import { builtAt } from "./built-at";
import { OfferBannerLeaf, type BannerWords } from "./OfferBannerLeaf";

/** Every phase's words, written here so the leaf can turn at a boundary without a request or a copy key. */
function bannerWords(): BannerWords {
  const sales = SALES.map((sale) => {
    // The price a checkout started in the sale's last moment is sold, so the banner never says another.
    const price = priceAt(new Date(sale.ends - 1));
    return {
      phase: sale.phase,
      ends: sale.ends,
      name: copy("offer.banner.name", { name: copy(sale.name, offerSlots(new Date(sale.ends - 1))) }),
      price: copy("offer.banner.price", { price }),
      lastPrice: copy("offer.banner.last.price", { price }),
      timer: copy("offer.banner.timer", { endsOn: offerSlots(new Date(sale.ends - 1)).endsOn }),
    };
  });
  return {
    label: copy("offer.banner.label"),
    sales,
    struck: euros(LIST_PRICE_EUR_CENTS),
    standard: copy("offer.banner.standard", { standardPrice: euros(LIST_PRICE_EUR_CENTS) }),
    last: copy("offer.banner.last"),
    never: copy("offer.banner.never"),
    endsIn: copy("offer.banner.ends"),
    see: copy("offer.banner.see"),
    seeShort: copy("offer.banner.see.short"),
    standing: copy("offer.banner.standing"),
    scan: copy("chrome.cta.start"),
    places: { left: copy("offer.banner.places", { left: LEFT_SLOT, places: String(OFFER_PLACES) }), all: copy("offer.places.all", { places: String(OFFER_PLACES) }) },
    units: [copy("offer.clock.days"), copy("offer.clock.hours"), copy("offer.clock.minutes"), copy("offer.clock.seconds")],
  };
}

/** The static HTML carries the phase at build; the leaf corrects it on mount and at each boundary. */
export async function OfferBanner(): Promise<React.JSX.Element> {
  return <OfferBannerLeaf builtAt={(await builtAt()).getTime()} words={bannerWords()} />;
}
