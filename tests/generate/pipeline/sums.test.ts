import { expect, it } from "vitest";
import { rateOf, workedSum } from "@/lib/generate/pipeline/sums";

it.each([
  ["$95 /mo Monthly For content managers", ["$1,140"]],
  ["95 € pro Monat, monatlich", ["1,140 €"]],
  ["$10 per user per month", ["$30", "$360"]],
  ["$950 /yr billed annually", undefined],
  ["$79 /mo Billed annually", undefined],
  ["79 € pro Monat, jährlich abgerechnet", undefined],
  ["$79 monthly yearly", undefined],
])("counts the period of %s once, and makes no sum where it is unclear", (text, made) => {
  const rate = rateOf(text);
  expect((rate && workedSum(rate, "en"))?.steps.map((step) => step.is)).toEqual(made);
});
