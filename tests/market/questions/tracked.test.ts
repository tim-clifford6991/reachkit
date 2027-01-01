// The tracked questions never pass their cap, so their cost is flat, and a page's question leaves after eight weeks unnamed.
import { describe, expect, it } from "vitest";
import { PAGE_QUESTION_RETIRE_WEEKS } from "../../../src/lib/config/constants.ts";
import {
  lastAskedByPage,
  missesByPage,
  trackedQuestions,
  type PageQuestionCandidate,
} from "../../../src/lib/market/questions/tracked.ts";

/** One live page, ranked where the caller says. The question is the
 *  opportunity's own asked-as form; nothing here composes one. */
function page(n: number, position: number | null): PageQuestionCandidate {
  return {
    publicationId: `pub-${String(n).padStart(2, "0")}`,
    liveUrl: `https://example.com/page-${n}`,
    question: `What is page ${n} about?`,
    search: `page ${n} search`,
    position,
    publishedAt: null,
    linked: false,
  };
}

/** The pass's clock: a Monday morning. */
const NOW = new Date("2026-10-19T04:00:00.000Z");
const DAY_MS = 86_400_000;

/** A page that went live `days` before the pass. */
function live(n: number, days: number, extra: Partial<PageQuestionCandidate> = {}): PageQuestionCandidate {
  return { ...page(n, null), publishedAt: new Date(NOW.getTime() - days * DAY_MS).toISOString(), ...extra };
}

/** `n` live pages, ranked 1, 2, 3 … — so "nearest the first page first" has
 *  an order to be right or wrong about. */
function pages(n: number): PageQuestionCandidate[] {
  return Array.from({ length: n }, (_, i) => page(i + 1, i + 1));
}

const NO_MISSES = new Map<string, number>();

describe("SPEC §6 — the tracked set never grows past 24, whatever the customer publishes", () => {
  it("with 30 live pages the pass still tracks exactly 24 — the issue's own done-when", () => {
    const tracked = trackedQuestions({ selected: 12, candidates: pages(30), misses: NO_MISSES, now: NOW });

    expect(tracked.tracked).toBe(24);
    expect(tracked.asked).toHaveLength(12);
    // The eighteen that did not fit are waiting, not retired: nothing is
    // wrong with them and they are asked the week a slot opens.
    expect(tracked.waiting).toHaveLength(18);
    expect(tracked.retired).toEqual([]);
  });
});

describe("SPEC §6 — the order the page slots are given in", () => {
  it("a climbing page is asked ahead of the due pages, and the longest unasked ahead of last week's, in the same slots", () => {
    const due = Array.from({ length: 14 }, (_, i) => live(i + 1, 14));
    const climbing = live(15, 40, { position: 12 });
    const first = trackedQuestions({ selected: 12, candidates: [...due, climbing], misses: NO_MISSES, now: NOW });
    expect(first.asked[0]?.publicationId).toBe("pub-15");
    expect(first.asked).toHaveLength(12);

    const lastAsked = lastAskedByPage([{ asked: ["pub-01"] }, { asked: [] }, { asked: [] }, { asked: ["pub-02", "pub-01"] }]);
    const next = trackedQuestions({ selected: 23, candidates: [page(1, 4), page(2, 9)], misses: NO_MISSES, lastAsked, now: NOW });
    expect(next.asked.map((c) => c.publicationId)).toEqual(["pub-02"]);

    const climbers = Array.from({ length: 12 }, (_, i) => live(i + 1, 40, { position: 12 + i }));
    const full = trackedQuestions({
      selected: 12, candidates: [...climbers, live(13, 40)], misses: NO_MISSES, now: NOW,
      lastAsked: lastAskedByPage([{ asked: climbers.map((c) => c.publicationId) }, { asked: [] }, { asked: [] }, { asked: ["pub-13"] }]),
    });
    expect(full.asked.map((c) => c.publicationId)).toContain("pub-13");
  });
});

describe("SPEC §6 — a page's question leaves the set after 8 weeks without a mention", () => {
  it("retires at the eighth miss, not the seventh, and hands the slot to the next candidate", () => {
    const candidates = pages(13);
    const misses = new Map([
      ["pub-01", PAGE_QUESTION_RETIRE_WEEKS],
      ["pub-02", PAGE_QUESTION_RETIRE_WEEKS - 1],
    ]);
    const tracked = trackedQuestions({ selected: 12, candidates, misses, now: NOW });

    expect(tracked.retired.map((c) => c.publicationId)).toEqual(["pub-01"]);
    // Seven misses is still in the set: the rule is eight.
    expect(tracked.asked.map((c) => c.publicationId)).toContain("pub-02");
    // Twelve slots, and the thirteenth page takes the retired one's.
    expect(tracked.asked).toHaveLength(12);
    expect(tracked.asked.map((c) => c.publicationId)).toContain("pub-13");
    expect(tracked.tracked).toBe(24);
  });

  it("a week that did not ask a page is not a week the answer was no", () => {
    // Eight weeks of history, but this page was only asked in three of them
    // — it was published four weeks ago, or a ceiling stopped the pages.
    // Three misses, not eight, so nothing retires.
    const weeks = [
      { asked: ["pub-01"], mentioned: [] },
      { asked: [], mentioned: [] },
      { asked: ["pub-01"], mentioned: [] },
      { asked: [], mentioned: [] },
      { asked: ["pub-01"], mentioned: [] },
      { asked: [], mentioned: [] },
      { asked: [], mentioned: [] },
      { asked: [], mentioned: [] },
    ];
    const misses = missesByPage(weeks);
    expect(misses.get("pub-01")).toBe(3);
    expect(
      trackedQuestions({ selected: 12, candidates: [page(1, 4)], misses, now: NOW }).retired
    ).toEqual([]);
  });
});
