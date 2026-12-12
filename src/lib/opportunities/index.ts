// BUILD §7 — the opportunity engine's public entry point.
//
// Everything a caller outside `src/lib/opportunities/` may use, and
// nothing else. The family derivations, the candidate shape, the store
// port's row type and the winnability bars are internal: a caller that
// reached them could produce an opportunity measured evidence did not.
export type { Opportunity } from "./types";
export { ASSET_KIND_OF } from "./types";

export { rankOpen } from "./rank/open";
export { planLinkBacks, planMovedLinks, planRefreshes } from "./refresh";
export { eligible } from "./readiness";
export { clusterKey } from "./cluster";
export { committedWeek, weekChosenOn, pageForDay, planFirstWeek, planWeek, supplyDepth, supplyMeasured, supplyNotice, supplyState, type SupplyNotice } from "./plan";
export { contentTypeOf, type ContentType } from "./content-type";
export { pageTypeOf } from "./page-type";
export { sitePagesFor, type SitePage } from "./site-pages";
export { claimForDraft, dismissForVeto, giveBackClaim, queueForDraft, restTopic } from "./drafted";
export { choiceOf, explainChoice, type Choice } from "./derive/explain";
export { opportunityById, setOpportunityStore } from "./store";

// What a paid pass does with what it measured: derive, then count the writable days of a committed week.
export { cachedRivalRows, deriveForPass } from "./pass";

// §9's weekly judgement of the pages the engine's opportunities became
// (REQ-063). It lives under `opportunities/` because a verdict is the
// acceptance test an opportunity was created with, decided — not a second
// fact about a page.
export type { PageStanding } from "./verdicts";
export { judgeWeek, readWeek } from "./verdicts";
