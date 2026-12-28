import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../../mail/env-fixture";
import type { SetupProgressState, SetupStore, SetupSubmission } from "@/app/(account)/setup/submit";
import { HostnameTakenError } from "@/lib/publish/destinations/hosted/label";
import { setBillingStore } from "../../stores";

const PAID_AT = new Date(Date.UTC(2026, 8, 5, 9, 30, 0));
const SITE = "site-1";
const USER = "user-1";

// The gate reads billing's store, whose module parses the environment when it loads.
applyEnvFixture();
const { completeSetup } = await import("@/app/(account)/setup/submit");
const { payingStore } = await import("../../account/billing/memory-store");

beforeEach(() => setBillingStore(payingStore()));
afterEach(() => setBillingStore(null));

const SUBMISSION: SetupSubmission = { domain: "example.com", timezone: "Europe/Lisbon" };

interface Recorder {
  committed: { siteId: string; submission: SetupSubmission; hostname: string }[];
  enqueued: string[];
}

function storeOf(
  over: Partial<SetupStore> = {}
): { store: SetupStore; recorder: Recorder } {
  const recorder: Recorder = { committed: [], enqueued: [] };
  const store: SetupStore = {
    resolvesInDns: async () => true,
    claimWebsite: async () => true,
    hostnameTaken: async () => false,
    heldHost: async () => null,
    readProgress: async (): Promise<SetupProgressState> => ({
      complete: false,
      siteId: SITE,
      paidAt: PAID_AT,
    }),
    commitSetup: async (a) => {
      recorder.committed.push(a);
    },
    enqueueDeepPass: async (siteId) => {
      recorder.enqueued.push(siteId);
    },
    ...over,
  };
  return { store, recorder };
}

describe("SPEC §5 (2026-09-20) — the finish commits everything and the pass is running", () => {
  it("one call completes setup and enqueues the deep pass", async () => {
    const { store, recorder } = storeOf();
    const result = await completeSetup(store, { userId: USER, submission: SUBMISSION });
    expect(result).toEqual({ ok: true, siteId: SITE });
    expect(recorder.committed).toHaveLength(1);
    expect(recorder.enqueued).toEqual([SITE]);
  });
});

describe("a taken name never stops a founder", () => {
  it("the next free name is taken, also where another site claims one between the check and the commit", async () => {
    const claimed: string[] = [];
    const { store } = storeOf({
      hostnameTaken: async ({ hostname }) => hostname === "content.example.com",
      commitSetup: async ({ hostname }) => {
        claimed.push(hostname);
        if (hostname === "content-2.example.com") throw new HostnameTakenError(hostname);
      },
    });
    expect(await completeSetup(store, { userId: USER, submission: SUBMISSION })).toEqual({ ok: true, siteId: SITE });
    expect(claimed).toEqual(["content-2.example.com", "content-3.example.com"]);
  });

  it("the name an open tab still sends is kept, and one that is no name is the default", async () => {
    const { store, recorder } = storeOf();
    for (const label of ["Blog", "not a name"]) await completeSetup(store, { userId: USER, submission: { ...SUBMISSION, label } });
    expect(recorder.committed.map((a) => a.hostname)).toEqual(["blog.example.com", "content.example.com"]);
  });
});

it("a name chosen in an earlier setup stands for the same website, and not for another", async () => {
  const { store, recorder } = storeOf({ heldHost: async () => "blog.example.com" });
  for (const domain of ["example.com", "example.org"]) await completeSetup(store, { userId: USER, submission: { ...SUBMISSION, domain } });
  expect(recorder.committed.map((a) => a.hostname)).toEqual(["blog.example.com", "content.example.org"]);
});

describe('REQ-025 c4 — "when they return to it, then they are not asked the three decisions again"', () => {
  it("a second submit refuses with already_complete and starts no second pass", async () => {
    const { store, recorder } = storeOf({
      readProgress: async () => ({ complete: true, siteId: SITE, completedAt: PAID_AT }),
    });
    const result = await completeSetup(store, { userId: USER, submission: SUBMISSION });
    expect(result).toEqual({ ok: false, refused: "already_complete" });
    expect(recorder.committed).toEqual([]);
    expect(recorder.enqueued).toEqual([]);
  });
});

describe("refusal order, and what each refusal leaves behind", () => {
  it("no active access is refused first — before the domain is even looked at", async () => {
    setBillingStore(payingStore(() => false));
    const resolvesInDns = vi.fn(async () => true);
    const { store, recorder } = storeOf({ resolvesInDns });
    const result = await completeSetup(store, {
      userId: USER,
      submission: { ...SUBMISSION, domain: "not a domain" },
    });
    expect(result).toEqual({ ok: false, refused: "no_active_access" });
    expect(resolvesInDns).not.toHaveBeenCalled();
    expect(recorder.committed).toEqual([]);
  });

  it("an unparseable domain refuses with not_a_domain and writes nothing", async () => {
    const { store, recorder } = storeOf();
    const result = await completeSetup(store, {
      userId: USER,
      submission: { ...SUBMISSION, domain: "not a domain" },
    });
    expect(result).toEqual({ ok: false, refused: "not_a_domain" });
    expect(recorder.committed).toEqual([]);
    expect(recorder.enqueued).toEqual([]);
  });

  it("REQ-021 c9 — a domain that does not resolve refuses with invalid_domain and writes nothing", async () => {
    const { store, recorder } = storeOf({ resolvesInDns: async () => false });
    const result = await completeSetup(store, { userId: USER, submission: SUBMISSION });
    expect(result).toEqual({ ok: false, refused: "invalid_domain" });
    expect(recorder.committed).toEqual([]);
  });
});

describe("the completion is committed before the pass is enqueued", () => {
  it("an enqueue that throws leaves the founder complete", async () => {
    const { store, recorder } = storeOf({
      enqueueDeepPass: async () => {
        throw new Error("the queue is down");
      },
    });
    const result = await completeSetup(store, { userId: USER, submission: SUBMISSION });
    expect(result).toEqual({ ok: true, siteId: SITE });
    expect(recorder.committed).toHaveLength(1);
  });

  it("issue #782 — a failed send is retried, and a send that then lands is sent once", async () => {
    let attempts = 0;
    const { store, recorder } = storeOf({
      enqueueDeepPass: async (siteId) => {
        attempts += 1;
        if (attempts === 1) throw new Error("the queue blinked");
        recorder.enqueued.push(siteId);
      },
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = await completeSetup(store, { userId: USER, submission: SUBMISSION });
    expect(result).toEqual({ ok: true, siteId: SITE });
    expect(attempts).toBe(2);
    expect(recorder.enqueued).toEqual([SITE]);
  });

  it("issue #782 — a queue that stays down is tried a bounded number of times, and the founder is still complete", async () => {
    let attempts = 0;
    const { store } = storeOf({
      enqueueDeepPass: async () => {
        attempts += 1;
        throw new Error("the queue is down");
      },
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await completeSetup(store, { userId: USER, submission: SUBMISSION })).toEqual({ ok: true, siteId: SITE });
    expect(attempts).toBe(3);
  });

  it("the commit happens first — the enqueue never runs against an uncommitted setup", async () => {
    const order: string[] = [];
    const { store } = storeOf({
      commitSetup: async () => {
        order.push("commit");
      },
      enqueueDeepPass: async () => {
        order.push("enqueue");
      },
    });
    await completeSetup(store, { userId: USER, submission: SUBMISSION });
    expect(order).toEqual(["commit", "enqueue"]);
  });
});

describe("siteId is never read from the request body", () => {
  it("the site written to is the one the store resolved from the account, not one the caller named", async () => {
    const { store, recorder } = storeOf({
      readProgress: async () => ({ complete: false, siteId: "the-real-site", paidAt: PAID_AT }),
    });
    await completeSetup(store, {
      userId: USER,
      // A payload carrying a site id is not a shape `SetupSubmission`
      // admits; cast here only to prove the extra member is ignored.
      submission: { ...SUBMISSION, siteId: "someone-elses-site" } as SetupSubmission,
    });
    expect(recorder.committed[0]?.siteId).toBe("the-real-site");
  });
});
