// BUILD §9 — the hosted destination: `content.{customer-domain}` by CNAME to the edge route `src/app/(hosted)/**`, which
// serves pages by Host header. Nothing leaves the process: the page is the `publications` row, whose unique index is the
// at-most-once guarantee.
export { taggedForHosted } from "./cache";
export {
  draftAsPage,
  hostedIdentity,
  livePageBySlug,
  livePagesForSite,
  readDescription,
  readFaq,
} from "./store";
export { hostedAnswerRow, type HostedAnswerRow } from "./answer";
export type { HostedIdentity, HostedListing, HostedPage } from "./store";
