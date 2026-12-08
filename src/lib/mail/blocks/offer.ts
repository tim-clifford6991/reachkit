// BUILD §12 — the offer's lines at a moment, written once so the price block, the band and their text twins state the same figures.
// Every figure is `launch.ts`'s and every sentence a `keys/offer.ts` key; no markup here.
import { launchState, offerSlots, phaseAt, priceAt } from "@/lib/account/offer/launch";
import { copy, type CopyKey } from "@/lib/presentation/copy";

/** Stands in the standard price's slot so the struck figure can be cut out of its own sentence; a private-use character no copy holds. */
const STRUCK = "";

const BAND_NAME = { launch: "offer.band.launch", kickstart: "offer.band.kickstart" } as const satisfies Record<string, CopyKey>;

/** The price block's lines in reading order; the standard price, tag and lock line are `null` once no sale is open. */
export interface PriceLines {
  /** "Standard price ", the struck figure and ", now", so only the figure is struck. */
  readonly standard: { readonly before: string; readonly figure: string; readonly after: string } | null;
  readonly price: string;
  /** Written "38% off", never "−38%", which a screen reader reads as "minus". */
  readonly tag: string | null;
  readonly lock: string | null;
}

export function priceLinesOf(at: Date): PriceLines {
  if (launchState(at).arm === "after") {
    return { standard: null, price: copy("offer.banner.price", { price: priceAt(at) }), tag: null, lock: null };
  }
  const slots = offerSlots(at);
  const [before = "", after = ""] = copy("offer.banner.standard", { standardPrice: STRUCK }).split(STRUCK);
  return {
    standard: { before, figure: slots.standardPrice, after },
    price: copy("offer.banner.price", { price: slots.price }),
    tag: copy("offer.price.off.said", { percentOff: slots.percentOff }),
    lock: copy("offer.locked.never", { endsOn: slots.endsOn }),
  };
}

/** The open sale's eyebrow, name and launch name, or `null` once no sale is open. */
export function bandLinesOf(at: Date): { readonly eyebrow: string; readonly name: string; readonly launch: string } | null {
  if (launchState(at).arm === "after") return null;
  const { phase, sale } = phaseAt(at);
  if (phase === "standing") return null;
  const slots = offerSlots(at);
  // The sale's name and its launch name take the same slots (the places, the guarantee's days).
  const vars = { places: slots.places, days: slots.guaranteeDays, avatar: "" };
  return { eyebrow: copy("offer.banner.label"), name: copy(sale.name, vars), launch: copy(BAND_NAME[phase], vars) };
}
