// BUILD §7 and SPEC §0 — the closed surface: nine kinds, four families,
// three forms.
import "../env";
import { describe, expect, it } from "vitest";
import {
  FAMILY_OF,
  type Family,
  type OpportunityType,
} from "../../../src/lib/opportunities/types";

const OPPORTUNITY_TYPES = Object.keys(FAMILY_OF) as (keyof typeof FAMILY_OF)[];

describe('§7\'s table plus SPEC §0\'s Earn — "Types, closed enum"', () => {
  it("the enum is exactly the ten, in §7's own order, the page fix beside unblock, and Earn last", () => {
    expect(OPPORTUNITY_TYPES).toEqual([
      "answer_page",
      "keyword_page",
      "comparison_page",
      "format_page",
      "expand_page",
      "answerable_page",
      "refresh_page",
      "unblock",
      "fix_page",
      "listed_page",
    ]);
  });

  it("the type-to-family map is total over the nine and yields exactly four families", () => {
    for (const type of OPPORTUNITY_TYPES) {
      expect(FAMILY_OF[type]).toBeDefined();
    }
    expect(new Set(Object.values(FAMILY_OF))).toEqual(
      new Set<Family>(["write", "improve", "fix", "earn"])
    );
  });

  it("§7's table, family by family", () => {
    const byFamily = (family: Family) => OPPORTUNITY_TYPES.filter((t) => FAMILY_OF[t] === family);
    expect(byFamily("write")).toEqual([
      "answer_page",
      "keyword_page",
      "comparison_page",
      "format_page",
    ]);
    expect(byFamily("improve")).toEqual(["expand_page", "answerable_page", "refresh_page"]);
    expect(byFamily("fix")).toEqual(["unblock", "fix_page"]);
    // SPEC §0: Earn is a family of its own, and `listed_page` is its one kind.
    expect(byFamily("earn")).toEqual(["listed_page"]);
  });

  it("a tenth type does not type-check", () => {
    // @ts-expect-error — the enum is closed; a tenth kind is a compile error.
    const ninth: OpportunityType = "video_page";
    expect(ninth).toBe("video_page");
  });

  it("the map is frozen — a caller cannot re-home a type at runtime", () => {
    expect(Object.isFrozen(FAMILY_OF)).toBe(true);
  });
});
