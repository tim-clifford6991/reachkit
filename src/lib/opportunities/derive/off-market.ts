import type { MarketConclusion } from "@/lib/market/infer/types";
import { measuredMarketOf, neverMeasured } from "@/lib/market/questions/measured";
import type { Opportunity } from "../types";
import { isNewPage } from "./same-question";

/** Whether a new page's search is none this market is measured by: another place's, another seller's or a polluted word's. What belongs to another market is the judgement's to say, never a word list's. */
export function offMarketOf(market: MarketConclusion | null): (o: Pick<Opportunity, "family" | "targetQuery">) => boolean {
  const inForce = measuredMarketOf(market), measured = inForce && { ...inForce, notOurMarket: [] };
  return (o) => isNewPage(o) && measured !== undefined && o.targetQuery !== null && neverMeasured(o.targetQuery, measured) !== null;
}
