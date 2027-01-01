// Every stored free report: a quote is one line of the answer's own words, and no card draws a count over zero searches.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { aiFigureOf, answerQuoteOf, presenceFigureOf } from "@/lib/scan/sections";
import { readStoredReport } from "@/lib/scan/report";

const dir = path.resolve(import.meta.dirname, "../../fixtures/walk/free");
const reports = readdirSync(dir).flatMap((f) => (JSON.parse(readFileSync(path.join(dir, f), "utf8")) as { sites: { stored: { scan: { report: unknown } } | null }[] }).sites.flatMap((s) => (s.stored ? [readStoredReport(s.stored.scan.report)] : [])));
const NOT_WORDS = /https?:|www\.|[[\]【】<>|*_\n]|&[#a-z0-9]+;|^(?:\d+[.)]|[•+#>-])\s/;

it("quotes one line of words and draws no figure over zero searches, on every stored report", () => {
  const quotes = reports.flatMap((r) => (r.aiAnswers ? [answerQuoteOf(r.aiAnswers, r.serps)?.text] : [])).filter((q) => q !== undefined);
  expect(quotes.length).toBeGreaterThan(5);
  for (const q of quotes) expect(q).not.toMatch(NOT_WORDS);
  for (const r of reports) {
    expect(aiFigureOf(r.aiAnswers) === null).toBe((r.aiAnswers?.answeredSearches ?? 0) === 0);
    expect(presenceFigureOf(r.presence) === null).toBe((r.presence?.measuredSearches ?? 0) === 0);
  }
  expect(reports.some((r) => r.presence?.measuredSearches === 0) && reports.some((r) => r.aiAnswers?.answeredSearches === 0)).toBe(true);
});
