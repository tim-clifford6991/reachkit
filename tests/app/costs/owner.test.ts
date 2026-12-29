// tests/app/costs/owner.test.ts — issue 1478: the cost page is the owner's.
// An account signed in at an address `OWNER_EMAILS` names gets it, whatever
// the case it was typed in; any other account, and one that cannot be read,
// does not.
import "../../generate/env";
import { describe, expect, it, vi } from "vitest";

const { emails, signedIn, walk, pages } = vi.hoisted(() => ({
  pages: { ownersPages: vi.fn(async () => []), askOwnersPage: vi.fn(async () => "there"), enterWebsite: vi.fn(async () => ({ kind: "visit", visitId: "v", domain: "bakery-fixture.example" })) },
  emails: new Map<string, string>(),
  signedIn: { id: null as string | null },
  walk: { readWalk: vi.fn(async () => null), startTestCustomer: vi.fn(async () => null), nextStep: vi.fn(async () => true), deleteTestCustomer: vi.fn(async () => true) },
}));

vi.mock("@/lib/test-customer/walk", () => walk);
vi.mock("@/lib/free-page/owners", () => pages);
vi.mock("@/lib/free-page/visit", () => pages);
vi.mock("@/jobs/client", () => ({ sendSubjectEvents: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("not found"); } }));
vi.mock("@/lib/account/identity", () => ({ currentSession: async () => (signedIn.id === null ? null : { userId: signedIn.id }) }));
vi.mock("@/app/(account)/app/_session/account", () => ({ appAccount: async () => (signedIn.id === null ? { ok: false } : { ok: true, account: { userId: signedIn.id } }) }));

vi.mock("@/lib/db", () => ({
  dbAdmin: () => ({
    from: () => ({
      select: () => ({
        eq: (_column: string, id: string) => ({
          limit: async () => (id === "unreadable" ? { data: null, error: { message: "down" } } : { data: emails.has(id) ? [{ email: emails.get(id) }] : [], error: null }),
        }),
      }),
    }),
  }),
}));

const { env } = await import("@/lib/config/env");
const { isOwner, isOwnerAlias, isOwnerEmail, ownerAlias } = await import("@/lib/account/owner");
const { default: TestCustomerPage } = await import("@/app/(account)/app/test-customer/page");
const { deleteWalk, goToNextStep, startWalk } = await import("@/app/(account)/app/test-customer/actions");
const { default: FreePagesPage } = await import("@/app/(account)/app/free-pages/page");
const { goOn, makePage } = await import("@/app/(account)/app/free-pages/actions");

describe("who opens /app/costs", () => {
  it("an owner's address does, a customer's does not", async () => {
    const owner = env.OWNER_EMAILS[0]!;
    emails.set("owner", owner.toUpperCase());
    emails.set("customer", "founder@bakery-fixture.example");
    expect(await isOwner("owner")).toBe(true);
    expect(await isOwner("customer")).toBe(false);
    expect(await isOwner("unreadable")).toBe(false);
    expect(await isOwner("nobody")).toBe(false);
  });
});

describe("who makes a free page for a contact", () => {
  const form = new FormData();
  for (const [name, value] of [["website", "bakery-fixture.example"], ["channel", "linkedin"], ["question", "Who bakes?"]] as const) form.set(name, value);
  const doors = { page: () => FreePagesPage(), make: () => makePage({}, form), pick: () => goOn("v", {}, form) };
  emails.set("pages-owner", env.OWNER_EMAILS[0]!);
  emails.set("pages-customer", "founder@bakery-fixture.example");

  it("anyone but the owner is told not found by the page and by each press, and nothing is stored or asked for", async () => {
    for (const id of [null, "pages-customer", "unreadable"]) {
      signedIn.id = id;
      for (const [name, open] of Object.entries(doors)) await expect(open(), name).rejects.toThrow("not found");
    }
    for (const act of Object.values(pages)) expect(act).not.toHaveBeenCalled();
    signedIn.id = "pages-owner";
    for (const open of Object.values(doors)) await open();
    expect(pages.askOwnersPage.mock.calls).toEqual([["v", null, expect.any(Date)], ["v", "Who bakes?", expect.any(Date)]]);
  });
});

describe("who opens /app/test-customer and presses its three buttons", () => {
  const step = new FormData();
  step.set("step", "monday");
  const doors = { page: () => TestCustomerPage(), start: () => startWalk(), next: () => goToNextStep(step), delete: () => deleteWalk() };
  const address = ownerAlias("rk-0123456789abcdef.test");
  emails.set("walk-owner", env.OWNER_EMAILS[0]!);
  emails.set("walk-customer", "founder@bakery-fixture.example");
  emails.set("walk-test-customer", address);

  it.each([["signed out", null], ["a customer", "walk-customer"], ["the test customer", "walk-test-customer"], ["an account that cannot be read", "unreadable"]])("%s is told not found by the page and by each action, and nothing runs", async (_who, id) => {
    signedIn.id = id;
    for (const [name, open] of Object.entries(doors)) await expect(open(), name).rejects.toThrow("not found");
    for (const act of Object.values(walk)) expect(act).not.toHaveBeenCalled();
  });

  it("the owner is served by all of them", async () => {
    signedIn.id = "walk-owner";
    for (const open of Object.values(doors)) await open();
    for (const act of Object.values(walk)) expect(act).toHaveBeenCalledOnce();
    expect(walk.nextStep).toHaveBeenCalledWith("monday", expect.any(Date), expect.any(Function));
  });

  it("a press that fails at Stripe says so and shows no error screen", async () => {
    walk.deleteTestCustomer.mockRejectedValueOnce(new Error("down"));
    expect([await deleteWalk(), await deleteWalk()]).toEqual([false, true]);
  });

  it("the test customer's address is the owner's mailbox and no owner's address", () => {
    expect(address).toMatch(new RegExp(`^${env.OWNER_EMAILS[0]!.split("@")[0]}\\+test-[0-9a-f]{8}@`));
    expect([isOwnerEmail(address), isOwnerAlias(address), isOwnerAlias("founder@bakery-fixture.example"), isOwnerAlias(env.OWNER_EMAILS[0]!)]).toEqual([false, true, false, false]);
  });
});
