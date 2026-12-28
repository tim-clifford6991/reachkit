// The owner's daily digest on two invented days, for the preview server and `npm run mail:samples`. Every website is reserved for examples.
import "./_env";
import type { DayFigures, Figure } from "../src/lib/mail/ops/day";
import type { DigestInput } from "../src/lib/mail/templates/ops/digest";
import type { PreviewMail } from "../tests/mail/preview/kinds";

const at = (day: number, usual = 0): Figure => ({ day, usual });

const QUIET: DayFigures = {
  day: "2026-12-26",
  leads: { figure: at(0, 1.4), who: [] },
  users: at(0, 0.4),
  customers: { figure: at(0, 0.4), who: [] },
  cancelled: { figure: at(0), who: [] },
  cardFailed: { figure: at(0), who: [] },
  paying: { count: 6, monthEurCents: 29400 },
  spend: { total: at(38, 412.5), vendors: [["anthropic", at(31, 290)], ["dataforseo", at(7, 122.5)]], work: [["draft", at(38, 260)], ["weekly", at(0, 152.5)]], ours: [] },
  limitCents: 1600,
  work: { written: at(0), published: at(0), corrected: at(0), failed: at(0), scansFinished: at(0), scansFailed: at(0) },
  own: [{ domain: "our-own-site.example", work: { written: at(1, 1), published: at(1, 0.9), corrected: at(0), failed: at(0), scansFinished: at(0, 0.1), scansFailed: at(0) } }],
  visits: { all: at(3, 4.1), google: at(1, 1.4), ai: at(0) },
  mailsSent: at(0, 6.1),
  mailsUnsent: at(0, 0.1),
};

const DAYS: Readonly<Record<"full" | "quiet", DigestInput>> = {
  quiet: { figures: QUIET, lines: [], due: [], week: null },
  full: {
    figures: {
      ...QUIET,
      day: "2026-12-27",
      leads: { figure: at(4, 1.4), who: [{ domain: "bakery.example", got: "page" }, { domain: "plumber.example", got: "page-coming" }, { domain: "cafe-with-a-long-name.example", got: "scan-page" }, { domain: "software.example", got: "scan" }] },
      users: at(2, 0.4),
      customers: { figure: at(2, 0.4), who: ["florist.example", "garage.example"] },
      cancelled: { figure: at(1, 0.1), who: ["dentist.example"] },
      cardFailed: { figure: at(1, 0.1), who: ["studio.example"] },
      paying: { count: 8, monthEurCents: 39200 },
      spend: {
        total: at(731, 412.5),
        vendors: [["anthropic", at(498, 290)], ["dataforseo", at(233, 122.5)]],
        work: [["draft", at(402, 260)], ["onboarding", at(188, 40)], ["free_scan", at(96, 60)], ["test", at(45, 52.5)]],
        ours: [["our-own-site.example", 61], ["test", 45]],
      },
      limitCents: 1800,
      work: { written: at(7, 5.6), published: at(6, 5.7), corrected: at(2, 0.1), failed: null, scansFinished: at(3, 0.9), scansFailed: at(1) },
      visits: { all: at(64, 41.3), google: at(31, 18.9), ai: at(5, 2.4) },
      mailsSent: at(11, 6.1),
      mailsUnsent: at(1, 0.1),
    },
    lines: [
      { occasion: "vendor-low", count: 1, codes: ["$4.20, 3 days"] },
      { occasion: "mail-stopped", count: 1, codes: ["studio.example bounced"] },
      { occasion: "job-failed", count: 3, codes: ["weekly/refresh TimeoutError", "lead/nurture TypeError"] },
      { occasion: "weekly-failed", count: 1, codes: ["2026-12-21 failed → next pass"] },
      { occasion: "free-page-delivered", count: 2, codes: ["-"] },
      { occasion: "warn", count: 1, codes: ["1441 of 1800 cents"] },
      { occasion: "paid", count: 2, codes: ["florist.example launch customer", "garage.example"] },
    ],
    due: [
      { place: 3, domain: "florist.example", days: null, by: new Date("2026-12-28T15:00:00Z") },
      { place: 1, domain: "garage.example", days: 14, by: new Date("2026-12-28T09:00:00Z") },
    ],
    week: { weekStart: "2026-12-21", scanIds: [], unmailed: [{ domain: "garage.example", reason: "switched-off" }] },
  },
};

export async function previewDigest(day: keyof typeof DAYS): Promise<PreviewMail> {
  const [{ buildOwnerDigest }, { composeMailParts }, { renderMailHtml }] = await Promise.all([import("../src/lib/mail/templates/ops"), import("../src/lib/mail/shell/compose"), import("../src/lib/mail/shell/render")]);
  const parts = composeMailParts({ kind: "ops", ...buildOwnerDigest(DAYS[day]) });
  return { ...parts, html: await renderMailHtml(parts.document) };
}
