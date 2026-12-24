// SPEC §4 (owner, 2026-10-19, E3) — Billing's "What you got this month",
// counted from stored rows for the period the customer last paid for.
// A count nothing measured is `null`, which the card draws as "not measured".
import { askedOf, readStoredReport } from "@/lib/scan/report";
import { billingStore } from "./store";

export interface MonthGot {
  readonly from: Date;
  readonly to: Date;
  /** New pages delivered in the period and still up, and when each went live. */
  readonly live: number;
  readonly liveAt: readonly Date[];
  /** What every finished pass in the period checked, added up; `null` where none finished, and `questions` where none asked AI. */
  readonly asked: { readonly searches: number; readonly questions: number | null } | null;
}

/** The monthly period that ends at `paidThrough`, on the same day of the
 *  month before, or that month's last day where it is shorter. */
export function periodEnding(paidThrough: Date): { from: Date; to: Date } {
  const from = new Date(paidThrough);
  const day = from.getUTCDate();
  from.setUTCDate(1);
  from.setUTCMonth(from.getUTCMonth() - 1);
  const last = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 0)).getUTCDate();
  from.setUTCDate(Math.min(day, last));
  return { from, to: new Date(paidThrough) };
}

/** The passes' counts added up, a report that cannot be read left out; `null` where none is left. */
function askedIn(reports: readonly unknown[]): MonthGot["asked"] {
  const passes = reports.flatMap((report) => {
    try {
      return [askedOf(readStoredReport(report))];
    } catch {
      return [];
    }
  });
  if (passes.length === 0) return null;
  const questions = passes.flatMap((pass) => pass.questions ?? []);
  return {
    searches: passes.reduce((sum, pass) => sum + pass.searches, 0),
    questions: questions.length === 0 ? null : questions.reduce((sum, n) => sum + n, 0),
  };
}

/** The account's current period, counted. `null` where it could not be read. */
export async function monthGot(userId: string, siteId: string): Promise<MonthGot | null> {
  const account = await billingStore().account(userId);
  if (!account.ok || account.account === null) return null;
  return monthEnding(siteId, new Date(account.account.paid_through));
}

/** The month ending at `end`, counted from the site's rows alone. `null` where it could not be read. */
export async function monthEnding(siteId: string, end: Date): Promise<MonthGot | null> {
  const { from, to } = periodEnding(end);
  const read = await billingStore().period(siteId, from, to);
  if (!read.ok) return null;
  const pages = read.pages.filter((row) => !row.refresh);
  return {
    from,
    to,
    live: pages.length,
    liveAt: pages.map((row) => new Date(row.published_at)),
    asked: askedIn(read.reports),
  };
}
