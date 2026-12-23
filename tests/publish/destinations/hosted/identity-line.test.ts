// SPEC §7 (D53, issue 1268) — the one line a hosted blog says about its
// business is what the business does, never an answer to a setup question.
//
// Found on content.reachkit.app: the index was described by the founder's
// answer to "what sets you apart", typo included.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../harness";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

import { hostedIdentity } from "@/lib/publish/destinations/hosted";

const SITE = { siteId: "site-1", domain: "reachkit.app" };
const ANSWERS = {
  edge: "Automation, Competitor Analysis, Correct Sizing for your business, Intelligent Daily Posts, Business Knowledge Bade",
  byline: "Tim, Reachkit Founder based in Berlin, Germany",
};
const JOB = "Understand where AI and search send buyers, then write pages to rank in those results";

function seed(a: { job: string | null; reworded: string | null; claims?: string[]; removed?: string[] }): void {
  db.seed("site_profiles", [
    { domain: SITE.domain, site_name: "ReachKit", logo_type: null, claims: a.claims ?? ["A free scan shows where buyers go."] },
  ]);
  db.seed("sites", [{ id: SITE.siteId, market: a.job === null ? null : { current: { category: "AI SEO", job: a.job } } }]);
  db.seed("site_profile_edits", [
    { site_id: SITE.siteId, removed: { claims: a.removed ?? [] }, added: {}, job: a.reworded, seen: {}, facts_off: [], answers: ANSWERS },
  ]);
}

beforeEach(() => db.reset());

describe("D53 — the hosted blog's line is written from the business", () => {
  it("is what the market says it sells, never the job, which speaks of the buyer, nor a setup answer", async () => {
    seed({ job: JOB, reworded: null });
    expect(await hostedIdentity(SITE)).toEqual({ name: "ReachKit", logoType: null, line: "AI SEO", offer: { category: "AI SEO", place: null, region: null } });
  });

  it("is the site's first claim where it speaks as the business, never the job, a slogan or a claim the customer removed", async () => {
    const line = async (claims: string[], removed: string[] = []) => {
      db.reset();
      seed({ job: JOB, reworded: "get their business found by having pages written", claims, removed });
      return (await hostedIdentity(SITE)).line;
    };
    expect(await line(["Wir backen jeden Tag frisches Bio-Brot."])).toBe("Wir backen jeden Tag frisches Bio-Brot.");
    expect(await line(["ReachKit writes pages for small businesses."])).toBe("ReachKit writes pages for small businesses.");
    expect(await line(["Clarity, finally."])).toBe("AI SEO");
    expect(await line(["We are the cheapest."], ["We are the cheapest."])).toBe("AI SEO");
  });
});

describe("E10 — the place it serves is the market's stored place and region, never more", () => {
  it("reads serves.name and serves.region off the adopted market", async () => {
    seed({ job: JOB, reworded: null });
    db.seed("sites", [{ id: SITE.siteId, market: { current: { category: "a plumber", serves: { name: "Austin", region: "TX" } } } }]);
    expect((await hostedIdentity(SITE)).offer).toEqual({ category: "a plumber", place: "Austin", region: "TX" });
  });
});

describe("issue 1479 — the hosted blog's name is read by the name rule", () => {
  it("never prints a protection page's name or a placeholder as the business's", async () => {
    for (const stored of ["Just a moment...", "<UNKNOWN>"]) {
      db.reset();
      seed({ job: JOB, reworded: null });
      db.seed("site_profiles", [{ domain: SITE.domain, site_name: stored, logo_type: null, claims: [] }]);
      expect((await hostedIdentity(SITE)).name).toBe("reachkit.app");
    }
  });
});
