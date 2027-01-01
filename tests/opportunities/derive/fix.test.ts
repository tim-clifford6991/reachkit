// BUILD §7 — the Fix family that is an instruction and never a page.
import "../env";
import { describe, expect, it } from "vitest";
import { AI_READER_AGENTS } from "../../../src/lib/config/constants";
import { measured } from "../../../src/lib/measure/measured";
import { fixCandidates } from "../../../src/lib/opportunities/derive/fix";
import type { OnPageFacts } from "../../../src/lib/measure/parse";
import type { RobotsPolicy } from "../../../src/lib/egress/types";
import { ON_PAGE, ROBOTS } from "../../scan/report/fixtures";
import { AT, SCAN_ID, SITE_ID, question, reportOf, serp } from "../fixtures";

function facts(over: Partial<OnPageFacts> = {}): OnPageFacts {
  return { ...ON_PAGE, ...over };
}

describe('§7: `unblock` is "instruction only, never generated, never automated"', () => {
  it("a robots policy that shuts every reader out yields one, with a gate test", () => {
    const shut: RobotsPolicy = { ...ROBOTS, disallowsAll: true };
    const report = reportOf(
      { questions: [question()], serps: [serp()] },
      { robots: measured(shut, AT), blockedAgents: [...AI_READER_AGENTS] }
    );
    const { candidates } = fixCandidates({ siteId: SITE_ID, scanId: SCAN_ID, report });
    const unblock = candidates.find((c) => c.evidence.family === "fix");
    expect(unblock).toBeDefined();
    expect(unblock!.type).toBe("unblock");
    expect(unblock!.evidence).toEqual({
      family: "fix",
      barrier: "robots_disallow",
      foundOnUrl: ROBOTS.origin,
    });
    expect(unblock!.acceptance).toEqual({ form: "gate_cleared", gate: "robots_disallow" });
  });

  it("a named AI reader shut out is its own barrier", () => {
    const report = reportOf(
      { questions: [question()], serps: [serp()] },
      { blockedAgents: [AI_READER_AGENTS[0]!] }
    );
    const { candidates } = fixCandidates({ siteId: SITE_ID, scanId: SCAN_ID, report });
    const evidence = candidates[0]!.evidence;
    if (evidence.family !== "fix" || !("barrier" in evidence)) throw new Error("unreachable");
    expect(evidence.barrier).toBe("blocked_ai_agent");
  });

  it("a home document telling every reader not to index it is another", () => {
    const report = reportOf(
      { questions: [question()], serps: [serp()] },
      {
        blockedAgents: [],
        onPage: measured(facts({ noindex: true, noindexAppliesToEveryReader: true }), AT),
      }
    );
    const { candidates } = fixCandidates({ siteId: SITE_ID, scanId: SCAN_ID, report });
    const evidence = candidates[0]!.evidence;
    if (evidence.family !== "fix" || !("barrier" in evidence)) throw new Error("unreachable");
    expect(evidence.barrier).toBe("noindex");
    expect(evidence.foundOnUrl).toBe(ON_PAGE.url);
  });

  it("an unblock carries no search, no band and no volume", () => {
    const report = reportOf(
      { questions: [question()], serps: [serp()] },
      { blockedAgents: [AI_READER_AGENTS[0]!] }
    );
    const only = fixCandidates({ siteId: SITE_ID, scanId: SCAN_ID, report }).candidates[0]!;
    expect(only.targetQuery).toBeNull();
    expect(only.fitBand).toBeNull();
    expect(only.volume).toBeNull();
    expect(only.title).toBeNull();
  });

  it("a site with no gate failing gets no instruction", () => {
    const report = reportOf({ questions: [question()], serps: [serp()] }, { blockedAgents: [] });
    expect(fixCandidates({ siteId: SITE_ID, scanId: SCAN_ID, report }).candidates).toEqual([]);
  });

  it("a noindex that does not apply to every reader is not a barrier", () => {
    const report = reportOf(
      { questions: [question()], serps: [serp()] },
      {
        blockedAgents: [],
        onPage: measured(facts({ noindex: true, noindexAppliesToEveryReader: false }), AT),
      }
    );
    expect(fixCandidates({ siteId: SITE_ID, scanId: SCAN_ID, report }).candidates).toEqual([]);
  });
});
