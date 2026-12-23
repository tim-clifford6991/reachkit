// The hash is what makes "is this check still current?" answerable without a stored flag: re-ordering or re-casing a
// list is not a change, and adding an entry is.
import "../env";
import { describe, expect, it } from "vitest";
import { listHash, normaliseList } from "../../../src/lib/generate/claims/hash";

describe("listHash — one definition, used by the writer of a verdict and the reader of the guard", () => {
  const list = ["HIPAA compliant", "Fastest on the market"];

  it("re-ordering the list gives one hash", () => {
    expect(listHash([...list].reverse())).toBe(listHash(list));
  });

  it("re-casing and re-spacing an entry gives one hash", () => {
    expect(listHash(["hipaa  compliant", "  FASTEST ON THE MARKET "])).toBe(listHash(list));
  });

  it("adding an entry changes it", () => {
    expect(listHash([...list, "SOC 2 certified"])).not.toBe(listHash(list));
  });

  it("removing an entry changes it", () => {
    expect(listHash([list[0]!])).not.toBe(listHash(list));
  });

  it("the empty list has a stable hash of its own", () => {
    expect(listHash([])).toBe(listHash([]));
    expect(listHash([])).not.toBe(listHash(list));
  });

  it("blank entries are not entries", () => {
    expect(listHash(["", "   ", ...list])).toBe(listHash(list));
    expect(normaliseList(["", "  "])).toEqual([]);
  });
});
