import { expect, it } from "vitest";
import { initialSetupState, onMarketConcluded } from "@/lib/market/setup/state";

it("opens a corrected report as the founder's stated market, which a conclusion does not replace", () => {
  const opened = initialSetupState({ domain: "cakes.example", report: { scanId: "s", category: "bakery", rivals: [], namedRivals: [], corrected: "wedding cakes" } });
  expect(opened.market).toEqual({ state: "stated", category: "wedding cakes" });
  expect(onMarketConcluded(opened, { category: "bakery", reason: "r" }).market).toEqual(opened.market);
});
