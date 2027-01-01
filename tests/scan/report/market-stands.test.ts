// A report's market stands or not from the report alone, and the missing
// pages read that one answer.
import { describe, expect, it } from "vitest";
import { unmeasured } from "@/lib/measure/measured";
import type { StoredReport } from "@/lib/scan/report";
import { marketStands } from "@/lib/scan/sections";
import { missingPagesOf } from "@/app/(public)/scan/[domain]/_problems/model";
import { FIXTURE_REPORT } from "@/app/(public)/scan/[domain]/_fixture/states";

const AT = new Date("2026-11-03T00:00:00.000Z");
const withdrawn = (because: string): StoredReport => ({ ...FIXTURE_REPORT, market: unmeasured("undeterminable", AT, because) });

describe("marketStands", () => {
  it("is false for a market withdrawn behind bot protection, and nothing is missing", () => {
    expect(marketStands(withdrawn("bot_protection"))).toBe(false);
    expect(missingPagesOf(withdrawn("bot_protection"))).toBeNull();
  });
});
