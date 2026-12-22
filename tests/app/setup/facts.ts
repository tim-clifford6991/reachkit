// A founder at setup with nothing submitted: what the free scan read and concluded of an agency software site.
import type { SetupFacts } from "@/app/(account)/setup/_setup/facts";
import { fromStored } from "@/lib/presentation/generated";
import { NO_EDITS } from "@/lib/site-profile/business/types";
import type { SiteProfile } from "@/lib/site-profile/types";

const CATEGORY = "project management software for agencies";
const RIVALS = ["asana.com", "monday.com", "clickup.com", "notion.so"];
const market = { job: "manage client projects", offeringType: "software", audienceTerms: ["agencies", "agency"], vocabulary: ["project", "management", "client", "portal"] };

export const FIXTURE_SITE_PROFILE: SiteProfile = Object.freeze({
  domain: "example.com",
  siteName: "Example Projects",
  products: ["project management", "agency time tracking"],
  claims: ["used by 400 agencies", "set up in an afternoon"],
  voice: {
    text: "Plain and direct, second person, short sentences.",
    tone: "plain and direct",
    person: "second person",
    vocabulary: ["projects", "agencies", "time tracking"],
    claimsToKeep: ["used by 400 agencies"],
    claimsToAvoid: ["the leading", "world-class"],
  },
  inventory: [{ url: "https://example.com/pricing", title: "Pricing", h1: "Pricing", purpose: "pricing" as const }],
  pagesRead: 5,
  refreshedAt: new Date("2026-09-12T06:00:00Z"),
});

export const FIXTURE_SETUP_FACTS: SetupFacts = Object.freeze({
  measured: { domain: "example.com", report: { scanId: "scan-fixture", category: CATEGORY, rivals: RIVALS.slice(0, 3), namedRivals: [] } },
  concluded: { category: CATEGORY, reason: "Its pages say so first.", rivals: RIVALS.map((domain) => ({ domain, reason: "Agencies compare it." })) },
  questions: {
    scanId: "scan-fixture",
    items: [{ n: 1, search: "client portal for agencies", wording: fromStored("questions.wording", "What shows an agency's clients their project?") }],
    derivable: {
      ownRanked: 400,
      proven: { volume: 1000, count: 0 },
      profile: { ...market, category: CATEGORY, namedRivals: [], brandTokens: ["example"] },
      market: [{ keyword: "client portal for agencies", volume: 320 }],
    },
  },
  profile: FIXTURE_SITE_PROFILE,
  market,
  edits: NO_EDITS,
  cnameTarget: "content.dev.reachkit.app",
  saved: null,
  locale: "US/en",
  place: "",
  passStage: "scoring",
  passChannel: "setup:site-fixture",
  passStartedAt: "2026-09-05T09:31:00.000Z",
});
