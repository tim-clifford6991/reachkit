// BUILD §7 — the opportunity engine's public entry point.
//
// Everything a caller outside `src/lib/opportunities/` may use, and
// nothing else. The family derivations, the candidate shape, the store
// port's row type and the winnability bars are internal: a caller that
// reached them could produce an opportunity measured evidence did not.
export type { Opportunity } from "./types";

export { planLinkBacks } from "./refresh";
export { committedWeek, weekChosenOn, pageForDay, planFirstWeek, planWeek, supplyDepth, supplyMeasured, supplyState, weekSupply } from "./plan";
export { sitePagesFor } from "./site-pages";
export { claimForDraft, dismissForVeto, giveBackClaim, queueForDraft, restTopic } from "./drafted";
export { choiceOf, explainChoice, type Choice } from "./derive/explain";
export { opportunityById } from "./store";

// What a paid pass does with what it measured: derive, then count the writable days of a committed week.
export { cachedRivalRows, deriveForPass } from "./pass";

export { judgeWeek, readWeek } from "./verdicts";
