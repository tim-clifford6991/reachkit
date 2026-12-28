// A weekly pass run twice rebuilds a template set as the panel once: the second run keeps the first's set and its restart mark.
import { describe, expect, it } from "vitest";
import { panelOf } from "../../../src/lib/market/prompts/generate.ts";
import { nextPromptSet, promptId } from "../../../src/lib/market/prompts/set.ts";

const templates = { prompts: [{ id: promptId("best plumber in austin"), kind: "category" as const, text: "best plumber in austin", addedAt: "2026-10-05T04:00:00.000Z" }], rotations: [] };
const repair = new Set(["water heater repair", "hot water heater repair", "fix my water heater"]);
const same = (a: string, b: string) => repair.has(a) && repair.has(b);
const panel = panelOf({
  same,
  searches: ["emergency plumber austin", "Plumber Austin", "water heater repair", "hot water heater repair", "fix my water heater", "drain cleaning cost", "rooter pros plumbing"],
  questions: ["How much does an emergency plumber cost?"],
  siteName: "Harbor Plumbing",
  rivals: [{ name: "Rooter Pros", domain: "rooterpros.com" }],
  language: "en",
});

describe("the panel rebuild, run twice", () => {
  it("the first run rebuilds under the restart mark; the second asks the same set and keeps the mark", () => {
    expect(panel.map((item) => item.text)).toEqual(["emergency plumber austin", "plumber austin", "water heater repair", "drain cleaning cost"]);
    expect(panel[0]?.question).toBe("How much does an emergency plumber cost?");
    const first = nextPromptSet(templates, panel, new Date("2026-11-23T04:00:00Z"), same);
    expect(first.rebuiltAt).toBe("2026-11-23T04:00:00.000Z");
    expect(nextPromptSet(first, panel, new Date("2026-11-23T04:30:00Z"), same)).toBe(first);
  });

  it("a stored set with three rewordings of one question keeps one, and the freed places are not filled again", () => {
    const search = (text: string) => ({ id: promptId(text), kind: "search" as const, text, addedAt: "2026-11-23T04:00:00.000Z" });
    const stored = { prompts: ["fix my water heater", "emergency plumber austin", "hot water heater repair", "water heater repair", "plumber austin", "drain cleaning cost"].map(search), rotations: [] };
    const cut = nextPromptSet(stored, [...panel.slice(0, 3), { kind: "search", text: "gas line repair" }], new Date("2026-12-28T04:00:00Z"), same);
    expect(cut.prompts.map((item) => item.text)).toEqual(["fix my water heater", "emergency plumber austin", "plumber austin", "drain cleaning cost"]);
    expect(nextPromptSet(cut, panel, new Date("2026-12-28T04:30:00Z"), same)).toBe(cut);
  });

  it("a stored set of 24 is cut once to twelve, today's searches first; the second run changes nothing", () => {
    const search = (text: string) => ({ id: promptId(text), kind: "search" as const, text, addedAt: "2026-11-23T04:00:00.000Z" });
    const stored = { prompts: [...Array.from({ length: 20 }, (_, i) => `old search ${i}`), ...panel.map((item) => item.text)].map(search), rotations: [] };
    const cut = nextPromptSet(stored, panel, new Date("2026-12-28T04:00:00Z"), same);
    expect(cut.prompts.map((item) => item.text)).toEqual([...panel.map((item) => item.text), ...Array.from({ length: 8 }, (_, i) => `old search ${i}`)]);
    expect(cut).not.toHaveProperty("rebuiltAt");
    expect(nextPromptSet(cut, panel, new Date("2026-12-28T04:30:00Z"), same)).toBe(cut);
  });

  it("the first wider questions on a set today's list mostly left: the second run buys no new question", () => {
    const search = (text: string) => ({ kind: "search" as const, text });
    const today = [...Array.from({ length: 7 }, (_, i) => search(`search ${i}`)), ...Array.from({ length: 5 }, (_, i) => ({ ...search(`need ${i}`), wider: true as const }))];
    const alone = (a: string, b: string) => a === b;
    for (const [size, shared] of [[12, 7], [12, 3], [12, 0], [8, 4], [5, 2], [5, 0]] as const) {
      const stored = { prompts: Array.from({ length: size }, (_, i) => ({ ...search(i < shared ? `search ${i}` : `old ${i}`), id: promptId(i < shared ? `search ${i}` : `old ${i}`), addedAt: "2026-12-21T04:00:00.000Z" })), rotations: [] };
      const first = nextPromptSet(stored, today, new Date("2026-12-28T04:00:00Z"), alone);
      expect(first.prompts).toHaveLength(12);
      expect(nextPromptSet(first, today, new Date("2026-12-28T04:30:00Z"), alone)).toBe(first);
    }
  });
});
