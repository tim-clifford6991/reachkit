// With the claims unreadable, `tellOnce` still tells, under one vendor key a job and day: the vendor sends one mail per key.
import { afterEach, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../env-fixture";

applyEnvFixture();
vi.mock("@/lib/db", () => {
  const down = () => { throw new Error("the database is down"); };
  return { dbAdmin: down, db: down };
});

const { EVER, reportIncident, tellOnce } = await import("../../../src/lib/mail/ops");
const { tellOwner } = await import("../../../src/lib/mail/ops/incident");
const { __setVendorTransportForTesting } = await import("../resend-stub");

afterEach(() => __setVendorTransportForTesting(null));

it("an outage over many hourly runs and customers mails each owner address once a job", async () => {
  const keys = new Map<string, Set<string>>();
  __setVendorTransportForTesting(async (payload, key) => {
    const to = String((JSON.parse(payload) as { to: string[] }).to[0]);
    keys.set(to, (keys.get(to) ?? new Set()).add(key));
    return { status: 200, headers: {}, body: JSON.stringify({ id: "v" }) };
  });
  const recorded: boolean[] = [];
  for (let run = 0; run < 3; run++) {
    for (const site of ["cafe.example", "plumber.example", "bakery.example"]) {
      recorded.push(await tellOnce("address/securing", site, (event) => reportIncident({ occasion: "address-securing", host: site }, undefined, event), EVER));
      recorded.push(await tellOnce("page-not-stored", site, (event) => tellOwner("page-not-stored", [site], undefined, event)));
    }
  }
  expect(keys.size).toBeGreaterThan(0);
  for (const each of keys.values()) expect(each.size).toBe(2);
  expect(recorded.some(Boolean), "nothing is recorded as told").toBe(false);
});
