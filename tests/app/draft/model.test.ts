// tests/app/draft/model.test.ts — BUILD §4.6, REQ-045 criteria 1-4 and 8-11
//
// The draft read, decided with no database at all: `assembleDraft` is pure,
// so every criterion about *what the view holds* is a call and an equality
// rather than a render.
import { describe, expect, it } from "vitest";
import {
  assembleDraft,
  doNothingOf,
  DO_NOTHING_COPY_KEY,
  NO_RULE_FACTS,
  type DraftFacts,
} from "@/app/(account)/app/draft/[draftId]/model";
import type { RecordedFact } from "@/lib/generate/fact";
import { NO_CHECKS } from "@/lib/generate/rules/types";

const AT = new Date("2026-09-14T06:00:00Z");
const PASSAGE = "HubSpot's free tier caps custom properties at ten per object.";
const BODY = `Compare the limits first.\n\n## Start there\n\n${PASSAGE} So check the ceiling.`;

function facts(): DraftFacts {
  return {
    draftId: "d1", title: "How to choose a CRM for a small team", description: "What to weigh.", writtenAt: AT, emailedAt: AT,
    bodyMd: BODY, bodyMdGenerated: BODY, state: "in_review", enteredReview: true, firstEditedAt: null,
    groundedFact: { passage: PASSAGE, url: "https://www.hubspot.com/pricing/crm", readAt: AT },
    claim: { state: "passed", at: AT }, mode: "autopilot", autoApprovesAt: new Date("2026-09-16T14:00:00Z"), lastSavedAt: null,
    record: {
      draftId: "d1", state: "in_review", opportunityId: "o1", targetQuery: "best crm", measuredAt: AT, mode: "approved", unpublishOutcome: null, seoNote: null,
      address: { offered: false, because: "never_made_live", copy: "record.address.neverMadeLive" }, verification: { kind: "never", because: "no_live_address" },
    },
    recordedChecks: NO_CHECKS, rulesFailed: false, target: { kind: "unknown" }, timeZone: "America/New_York",
    writtenFrom: { profileItems: [], facts: [] }, ruleFacts: NO_RULE_FACTS, domain: "example.com",
  };
}

/** The recorded fact of a draft that has one. `groundedFact` is nullable
 *  since #415 — a draft generation recorded no grounding for carries
 *  `null` — so a case about the passage says which draft it means. */
function grounding(f: DraftFacts): RecordedFact {
  if (f.groundedFact === null) throw new Error("this fixture draft records no grounding");
  return f.groundedFact;
}

describe("REQ-045 c1 — every word that would publish, with nothing withheld or summarised", () => {
  it("bodyMd is the stored body byte for byte", () => {
    const f = facts();
    expect(assembleDraft(f).bodyMd).toBe(f.bodyMd);
  });

  it("no truncation path exists: a body of any length comes back whole", () => {
    const long = "word ".repeat(20_000);
    const view = assembleDraft({ ...facts(), bodyMd: long });
    expect(view.bodyMd).toBe(long);
    expect(view.bodyMd.length).toBe(long.length);
  });

  it("the generated text is kept beside the current text, so the label can be truthful after an edit", () => {
    const f = facts();
    const edited = assembleDraft({ ...f, bodyMd: "rewritten", firstEditedAt: new Date(0) });
    expect(edited.bodyMd).toBe("rewritten");
    expect(edited.bodyMdGenerated).toBe(f.bodyMdGenerated);
  });
});

describe("REQ-045 c1 — the authorship label never presents the customer's words as ReachKit's", () => {
  it("an unedited draft carries edited:false", () => {
    expect(assembleDraft(facts()).authorship).toEqual({ edited: false });
  });

  it("an edited draft carries edited:true with the date it was first edited", () => {
    const at = new Date(Date.UTC(2026, 8, 15, 11, 25, 0));
    expect(assembleDraft({ ...facts(), firstEditedAt: at }).authorship).toEqual({
      edited: true,
      firstEditedAt: at,
    });
  });

  it("the two states are the whole union — there is no third, and no arm that drops the label", () => {
    const unedited = assembleDraft(facts()).authorship;
    const edited = assembleDraft({ ...facts(), firstEditedAt: new Date(0) }).authorship;
    expect([unedited.edited, edited.edited]).toEqual([false, true]);
  });
});

describe("REQ-045 c2 and c8 — the grounding follows the text and the fact is never rewritten", () => {
  it("the passage, its URL and its read date come back exactly as recorded", () => {
    const f = facts();
    const { passage, url, readAt } = assembleDraft(f).grounded;
    expect({ passage, url, readAt }).toEqual(f.groundedFact);
  });

  // Issue #415: the fixture used to be the only draft whose recorded shape
  // matched the reader. `DraftFacts` now carries `RecordedFact | null` —
  // the shape the pipeline writes — and a draft with no grounding is that
  // `null`, not an empty object of a shape of the screen's own.
  it("a draft with no recorded grounding assembles to nothing to mark and nothing to state", () => {
    const grounded = assembleDraft({ ...facts(), groundedFact: null }).grounded;
    expect(grounded).toEqual({ passage: "", url: "", readAt: null, present: false });
  });

  it("present is true while the recorded passage still occurs in the body", () => {
    expect(assembleDraft(facts()).grounded.present).toBe(true);
  });

  it("present is false once the passage is removed, and the passage itself is unchanged", () => {
    const f = facts();
    const recorded = grounding(f);
    const gone = assembleDraft({ ...f, bodyMd: f.bodyMd.replace(recorded.passage, "something else") });
    expect(gone.grounded.present).toBe(false);
    expect(gone.grounded.passage).toBe(recorded.passage);
  });

  it("present is recomputed, never read from the facts: a stored flag cannot contradict the body", () => {
    const f = facts();
    const editedFacts = { ...f, bodyMd: "Every free tier has a ceiling.", firstEditedAt: AT };
    expect(grounding(editedFacts).passage).toBe(grounding(f).passage);
    expect(assembleDraft(editedFacts).grounded.present).toBe(false);
  });

  it("re-wrapped whitespace is the same passage; a changed word is not", () => {
    const f = facts();
    const passage = grounding(f).passage;
    const rewrapped = f.bodyMd.replace(passage, passage.replace(/ /g, "\n"));
    expect(assembleDraft({ ...f, bodyMd: rewrapped }).grounded.present).toBe(true);
    const reworded = f.bodyMd.replace("caps custom properties", "caps custom fields");
    expect(assembleDraft({ ...f, bodyMd: reworded }).grounded.present).toBe(false);
  });
});

describe("REQ-045 c3, c9 and c11 — the claim outcome is carried in every case", () => {
  it("each of the four states is returned as it stands, and none is rewritten", () => {
    const f = facts();
    const at = new Date(0);
    expect(assembleDraft({ ...f, claim: { state: "passed", at } }).claim).toEqual({
      state: "passed",
      at,
    });
    expect(
      assembleDraft({ ...f, claim: { state: "failed", matchedEntry: "we are the cheapest", at } }).claim
    ).toEqual({ state: "failed", matchedEntry: "we are the cheapest", at });
    expect(assembleDraft({ ...f, claim: { state: "outstanding" } }).claim).toEqual({
      state: "outstanding",
    });
    expect(assembleDraft({ ...f, claim: { state: "nothing_to_check" } }).claim).toEqual({
      state: "nothing_to_check",
    });
  });

  it("an empty do-not-claim list is nothing_to_check and never passed", () => {
    const view = assembleDraft({ ...facts(), claim: { state: "nothing_to_check" } });
    expect(view.claim.state).toBe("nothing_to_check");
    expect(view.claim.state).not.toBe("passed");
  });

  it("a failed check keeps the entry it matched, so the customer can be told which one held the draft", () => {
    const view = assembleDraft({
      ...facts(),
      claim: { state: "failed", matchedEntry: "the only tool that", at: new Date(0) },
    });
    expect(view.claim.state === "failed" ? view.claim.matchedEntry : null).toBe("the only tool that");
  });
});

describe("REQ-045 c4 — what happens if you do nothing", () => {
  it("autopilot names its key and the time the page goes out", () => {
    const at = new Date(Date.UTC(2026, 8, 16, 14, 0, 0));
    expect(doNothingOf({ ...facts(), mode: "autopilot", autoApprovesAt: at })).toEqual({
      key: DO_NOTHING_COPY_KEY.autopilot,
      publishesAt: at,
    });
  });

  it("autopilot with no window left says nothing, rather than a promise with no time in it", () => {
    // Found by #931's shot harness, and a crash rather than a cosmetic
    // gap: `store.ts` reads a veto deadline only while a page is
    // `in_review`, so every published page on an autopilot site arrives
    // with `autoApprovesAt: null` — and the autopilot sentence is "It
    // publishes at {at} unless you stop it." Naming the key with no `at`
    // to fill made `copy()` throw and took the whole review screen with
    // it. There is no sentence to draw, so there is no key.
    expect(doNothingOf({ ...facts(), mode: "autopilot", autoApprovesAt: null })).toEqual({
      key: null,
      publishesAt: null,
    });
  });
});
