// tests/generate/claims/guard.test.ts — the outstanding-recheck guard (BUILD §8 hard rule 4): a page whose list changed
// is matched on its own words when it is read, so a listed claim is held and a clean page goes out.
import "../env";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AT, memoryStore, type MemoryStore } from "../fixtures";
import { setGenerateStore } from "../../stores";

const { llmMock } = vi.hoisted(() => ({ llmMock: vi.fn() }));
vi.mock("@/lib/llm", () => ({ llm: llmMock }));

let store: MemoryStore;
let listHash: typeof import("../../../src/lib/generate/claims/hash").listHash;
let claimRecheckOutstanding: typeof import("../../../src/lib/generate/claims/outstanding").claimRecheckOutstanding;
let outstandingMatch: typeof import("../../../src/lib/generate/claims/outstanding").outstandingMatch;

const LIST = ["HIPAA compliant"];

beforeEach(async () => {
  llmMock.mockReset();
  ({ listHash } = await import("../../../src/lib/generate/claims/hash"));
  ({ claimRecheckOutstanding, outstandingMatch } = await import(
    "../../../src/lib/generate/claims/outstanding"
  ));
  store = memoryStore();
  store.site = { ...store.site!, doNotClaim: LIST };
  setGenerateStore(store);
});

afterEach(() => {
  setGenerateStore(null);
});

describe("the guard is derived, never stored", () => {
  it("a draft whose passing verdict carries the current hash is not outstanding", async () => {
    store.seed({
      id: "d1",
      claim_check: { state: "passed", listHash: listHash(LIST), at: AT.toISOString() },
    });
    expect(await claimRecheckOutstanding("d1")).toBe(false);
  });

  it("a list changed since the check holds a page that states the new entry, naming it, and releases one that does not", async () => {
    const claim_check = { state: "passed", listHash: listHash(LIST), at: AT.toISOString() };
    store.seed({ id: "d1", body_md: "We are SOC 2 certified.", claim_check });
    store.seed({ id: "d2", body_md: "Text with nothing on the list.", claim_check });
    store.site = { ...store.site!, doNotClaim: [...LIST, "SOC 2 certified"] };
    expect([await claimRecheckOutstanding("d1"), await claimRecheckOutstanding("d2")]).toEqual([true, false]);
    expect(await outstandingMatch("d1")).toEqual({ matchedEntry: "SOC 2 certified" });
  });

  it("a draft with no verdict at all is outstanding", async () => {
    store.seed({ id: "d1" });
    expect(await claimRecheckOutstanding("d1")).toBe(true);
  });

  it("a draft the store does not hold is outstanding: a page we cannot read is not one we may release", async () => {
    expect(await claimRecheckOutstanding("nothing")).toBe(true);
  });

  it("it makes no model call", async () => {
    store.seed({ id: "d1" });
    await claimRecheckOutstanding("d1");
    expect(llmMock).not.toHaveBeenCalled();
  });
});

describe("outstandingMatch — the customer's own words, or nothing", () => {
  it("a failed verdict yields the entry it matched", async () => {
    store.seed({
      id: "d1",
      claim_check: {
        state: "failed",
        listHash: listHash(LIST),
        at: AT.toISOString(),
        matchedEntry: "HIPAA compliant",
      },
    });
    expect(await outstandingMatch("d1")).toEqual({ matchedEntry: "HIPAA compliant" });
  });

  it("a passing verdict yields null — there is nothing to name", async () => {
    store.seed({
      id: "d1",
      claim_check: { state: "passed", listHash: listHash(LIST), at: AT.toISOString() },
    });
    expect(await outstandingMatch("d1")).toBeNull();
  });
});
