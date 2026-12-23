// tests/market/questions/tracked.test.ts — SPEC §6 (2026-09-20, #908; both
// numbers confirmed as written by the owner 2026-09-21, §12 · #985), issue
// #919.
//
// "Each published page's own question may join the tracked set: **at most
// 24 tracked questions in all** (the twelve plus twelve) … and a page's
// question leaves the set after **8 weeks** without a mention. The set
// never grows past the cap, so its cost is flat."
//
// Pure: no database, no clock, no vendor, nothing stubbed — the cap
// arithmetic and the retirement, which are the two things the owner's worry
// (a set that grows with every page published) is answered by.
import { describe, expect, it } from "vitest";
import path from "node:path";
import { BATTERY, PAGE_QUESTION_RETIRE_WEEKS, TRACKED_QUESTIONS_MAX, VENDOR } from "../../../src/lib/config/constants.ts";
import {
  lastAskedByPage,
  missesByPage,
  slotDepth,
  trackedQuestions,
  type PageQuestionCandidate,
} from "../../../src/lib/market/questions/tracked.ts";
import { QUESTIONS_DIR, runtimeImportClosure } from "./import-graph.ts";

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
  it("the two pins are the numbers §6 states", () => {
    expect(TRACKED_QUESTIONS_MAX).toBe(24);
    expect(PAGE_QUESTION_RETIRE_WEEKS).toBe(8);
  });

  it("with 30 live pages the pass still tracks exactly 24 — the issue's own done-when", () => {
    const tracked = trackedQuestions({ selected: 12, candidates: pages(30), misses: NO_MISSES, now: NOW });

    expect(tracked.tracked).toBe(24);
    expect(tracked.asked).toHaveLength(12);
    // The eighteen that did not fit are waiting, not retired: nothing is
    // wrong with them and they are asked the week a slot opens.
    expect(tracked.waiting).toHaveLength(18);
    expect(tracked.retired).toEqual([]);
  });

  it("a site with two live pages tracks fourteen — and costs what fourteen cost", () => {
    // The other half of the cap's promise: it is a ceiling, not a quota, so
    // a small site is not asked twenty-four questions to fill it up.
    const tracked = trackedQuestions({ selected: 12, candidates: pages(2), misses: NO_MISSES, now: NOW });
    expect(tracked.asked).toHaveLength(2);
    expect(tracked.tracked).toBe(14);
    expect(tracked.waiting).toEqual([]);
  });

  it("the page half is whatever the market's questions left of the cap", () => {
    // A thin market selected nine, so the pages may have fifteen — the cap
    // is on the set, not on either half of it.
    const thin = trackedQuestions({ selected: 9, candidates: pages(30), misses: NO_MISSES, now: NOW });
    expect(thin.asked).toHaveLength(15);
    expect(thin.tracked).toBe(24);

    // And a market that somehow filled the cap by itself leaves no room —
    // without taking a slot from the twelve, which are not this function's
    // to trim.
    const full = trackedQuestions({ selected: 24, candidates: pages(30), misses: NO_MISSES, now: NOW });
    expect(full.asked).toEqual([]);
    expect(full.waiting).toHaveLength(30);
    expect(full.tracked).toBe(24);
    expect(trackedQuestions({ selected: 30, candidates: pages(5), misses: NO_MISSES, now: NOW }).tracked).toBe(30);
  });

  it("past the due pages, a page climbing at 11–30 comes first, and a page that ranks nowhere queues behind every page that does", () => {
    const candidates = [page(1, 40), page(2, null), page(3, 3), page(4, 11)];
    const asked = trackedQuestions({ selected: 22, candidates, misses: NO_MISSES, now: NOW }).asked;

    expect(asked.map((c) => c.publicationId)).toEqual(["pub-04", "pub-01"]);
    // Two passes over the same pages ask the same questions: the order is
    // total, so an unranked pair cannot swap between weeks.
    const ordered = trackedQuestions({ selected: 12, candidates, misses: NO_MISSES, now: NOW }).asked;
    expect(ordered.map((c) => c.publicationId)).toEqual(["pub-04", "pub-01", "pub-03", "pub-02"]);
  });

  it("holds the cap for any market size and any number of pages", () => {
    for (let selected = 0; selected <= 12; selected += 1) {
      for (const live of [0, 1, 12, 13, 30, 200]) {
        const tracked = trackedQuestions({ selected, candidates: pages(live), misses: NO_MISSES, now: NOW });
        expect(tracked.tracked).toBeLessThanOrEqual(TRACKED_QUESTIONS_MAX);
        expect(tracked.tracked).toBe(selected + tracked.asked.length);
        expect(tracked.asked.length + tracked.waiting.length).toBe(live);
      }
    }
  });
});

describe("SPEC §6 — the order the page slots are given in", () => {
  it("this week's pages are asked first, newest first, then the climbing ones", () => {
    const thisWeek = Array.from({ length: 7 }, (_, i) => live(i + 1, i));
    const lastWeek = Array.from({ length: 7 }, (_, i) => live(i + 8, 7 + i, { position: 15 }));
    const twoWeeks = Array.from({ length: 6 }, (_, i) => live(i + 15, 14 + i));
    const candidates = [...twoWeeks, ...lastWeek, ...thisWeek];

    const asked = trackedQuestions({ selected: 12, candidates, misses: NO_MISSES, now: NOW }).asked.map((c) => c.publicationId);
    expect(asked.slice(0, 7)).toEqual(thisWeek.map((c) => c.publicationId));
    expect(asked.slice(7)).toEqual(lastWeek.slice(0, 5).map((c) => c.publicationId));
  });

  it("a page is due at weeks 2, 4 and 8 after going live, and not in the weeks between", () => {
    const candidates = [1, 2, 3, 4, 5, 8, 9].map((weeks) => live(weeks, weeks * 7 + 1));
    const asked = trackedQuestions({ selected: 21, candidates, misses: NO_MISSES, now: NOW }).asked;
    expect(asked.map((c) => c.publicationId)).toEqual(["pub-02", "pub-04", "pub-08"]);
  });

  it("past the due pages: climbing at 11–30 nearest first, then seen at 31–100, then linked by AI, then the rest", () => {
    const candidates = [
      page(1, 5),
      page(2, 25),
      { ...page(3, 50), linked: true },
      page(4, 31),
      page(5, 11),
    ];
    const asked = trackedQuestions({ selected: 12, candidates, misses: NO_MISSES, now: NOW }).asked;
    expect(asked.map((c) => c.publicationId)).toEqual(["pub-05", "pub-02", "pub-04", "pub-03", "pub-01"]);
  });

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

  it("a page's result is read 100 deep at weeks 0 and 4 until it is seen, then ten places past where it was last seen, never under 20", () => {
    expect([0, 1, 2, 4, 5, 8].map((week) => slotDepth(live(1, week * 7 + 6), 0, NOW))).toEqual([100, 20, 20, 100, 20, 20]);
    expect(slotDepth(page(1, null), 0, NOW)).toBe(20);
    expect(slotDepth(page(1, 64), 0, NOW)).toBe(80);
    expect(slotDepth(page(1, 14), 0, NOW)).toBe(30);
    expect(slotDepth(page(1, 95), 0, NOW)).toBe(100);
    // On the first page the read is shallow, and still deep enough to see page two.
    expect(slotDepth(page(1, 1), 0, NOW)).toBe(20);
    expect(slotDepth(page(1, 10), 0, NOW)).toBe(20);
  });

  it("only the first twelve asked slots read deep; a thin market's slots past them read one page of ten", () => {
    const deep = TRACKED_QUESTIONS_MAX - BATTERY.QUESTIONS;
    expect(slotDepth(live(1, 0), deep - 1, NOW)).toBe(100);
    expect(slotDepth(live(1, 0), deep, NOW)).toBe(VENDOR.serpDepth);
    expect(slotDepth(page(1, 64), TRACKED_QUESTIONS_MAX - 1, NOW)).toBe(VENDOR.serpDepth);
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

  it("retires a page whose weeks ran out even where the set has room to spare", () => {
    // Retirement is about the question, not about the room: a question that
    // has told us what it is going to tell us stops being asked whether or
    // not anything is queued behind it.
    const tracked = trackedQuestions({
      selected: 12,
      candidates: pages(2),
      misses: new Map([["pub-01", 9]]),
      now: NOW,
    });
    expect(tracked.retired.map((c) => c.publicationId)).toEqual(["pub-01"]);
    expect(tracked.asked.map((c) => c.publicationId)).toEqual(["pub-02"]);
    expect(tracked.tracked).toBe(13);
  });

  it("counts the run of weeks that answered, and a mention resets it", () => {
    // Newest week first. `pub-01` was named three weeks ago, so its run is
    // two; `pub-02` has never been named in the window.
    const weeks = [
      { asked: ["pub-01", "pub-02"], mentioned: [] },
      { asked: ["pub-01", "pub-02"], mentioned: [] },
      { asked: ["pub-01", "pub-02"], mentioned: ["pub-01"] },
      { asked: ["pub-01", "pub-02"], mentioned: [] },
      { asked: ["pub-01", "pub-02"], mentioned: [] },
    ];
    const misses = missesByPage(weeks);
    expect(misses.get("pub-01")).toBe(2);
    expect(misses.get("pub-02")).toBe(5);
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

  it("a page with no history at all has missed nothing", () => {
    expect(missesByPage([]).size).toBe(0);
    const fresh = trackedQuestions({ selected: 12, candidates: pages(1), misses: missesByPage([]), now: NOW });
    expect(fresh.retired).toEqual([]);
    expect(fresh.asked).toHaveLength(1);
  });

  it("eight weeks of misses retires, however the history is spelled", () => {
    const weeks = Array.from({ length: PAGE_QUESTION_RETIRE_WEEKS }, () => ({
      asked: ["pub-01"],
      mentioned: [] as string[],
    }));
    const misses = missesByPage(weeks);
    expect(misses.get("pub-01")).toBe(PAGE_QUESTION_RETIRE_WEEKS);
    expect(
      trackedQuestions({ selected: 12, candidates: pages(1), misses, now: NOW }).retired.map((c) => c.publicationId)
    ).toEqual(["pub-01"]);
  });
});

describe("issue #919 — the arithmetic is pure", () => {
  it("reaches nothing but the two pins", () => {
    // The same rule `select.ts` is held to (BP-025 decision 1): the cap
    // arithmetic decides who is asked, and a module that can reach a
    // vendor, a database or a model from there is one that could spend
    // money while deciding it.
    const closure = runtimeImportClosure(path.join(QUESTIONS_DIR, "tracked.ts"));
    expect(closure.filter((file) => !file.startsWith("lib/config/constants"))).toEqual(["lib/market/questions/tracked.ts"]);
  });

  it("is total: it invents nothing from nonsense, and refuses no input", () => {
    const candidates = pages(3);
    // A negative or absurd `selected` cannot make the cap bigger.
    expect(trackedQuestions({ selected: -5, candidates, misses: NO_MISSES, now: NOW }).tracked).toBe(3);
    // A cap of zero asks no page question and retires none.
    const none = trackedQuestions({ selected: 0, candidates, misses: NO_MISSES, now: NOW, max: 0 });
    expect(none.asked).toEqual([]);
    expect(none.retired).toEqual([]);
    expect(none.waiting).toHaveLength(3);
    // A retirement window below one week would retire every page on its
    // first pass; the floor is one.
    expect(
      trackedQuestions({ selected: 0, candidates, misses: NO_MISSES, now: NOW, retireAfter: 0 }).retired
    ).toEqual([]);
  });
});
