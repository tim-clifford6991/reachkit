// The veto window is one to seven days, with no zero window.
import { describe, expect, it, vi } from "vitest";
import { fakeDb } from "../harness";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

import { VETO } from "@/lib/config/constants";
import { governingVetoHours } from "@/lib/publish/settings/veto";
import { invalidFields, toPublishingSettings } from "@/lib/publish/settings/settings";

describe("the governing veto window has a one-day floor", () => {
  it("a stored window under a day reads as a day; a longer one and a missing one read as themselves and the default", () => {
    expect(VETO.minDays).toBe(1);
    expect([0, 12, 23].map(governingVetoHours)).toEqual([24, 24, 24]);
    expect(governingVetoHours(72)).toBe(72);
    expect(governingVetoHours(null)).toBe(VETO.defaultHours);
  });

  it("the settings read and the settings save agree: 0 reads as 24 and cannot be saved", () => {
    expect(toPublishingSettings({ veto_hours: 0, publish_time: null, timezone: null }).vetoHours).toBe(24);
    expect(invalidFields({ vetoHours: 0 })).toContain("vetoHours");
    expect(invalidFields({ vetoHours: 24 })).toEqual([]);
  });
});
