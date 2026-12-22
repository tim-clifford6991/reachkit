// The report that stands for a site: its newest weekly one, or the customer's
// own scan (the newest deep pass that stored a report) as week 0.
import { now as clock } from "@/lib/config/now";
import { dbAdmin } from "@/lib/db";
import { readStoredReport, type StoredReport } from "@/lib/scan/report";
import { windowWeeks } from "../weekly/movement";
import { readWeekScans, type WeekReport } from "../weekly/store";

interface MinimalClient {
  from(table: string): {
    select(columns: string): {
      eq(column: string, value: string): {
        eq(column: string, value: string): {
          not(column: string, operator: string, value: null): {
            order(column: string, options: { ascending: boolean }): {
              limit(n: number): PromiseLike<{ data: { report: unknown }[] | null; error: { message: string } | null }>;
            };
          };
        };
      };
    };
  };
}

/** The newest, not the first: a market re-measured by a second deep pass is
 *  shown the reading that stands. `null` where none is stored or the read fails. */
async function readDeepReport(siteId: string): Promise<StoredReport | null> {
  const { data, error } = await (dbAdmin() as unknown as MinimalClient)
    .from("scans")
    .select("report")
    .eq("site_id", siteId)
    .eq("tier", "deep")
    .not("report", "is", null)
    .order("created_at", { ascending: false })
    .limit(1);
  const row = data?.[0];
  if (error !== null || row === undefined || row.report === null) return null;
  return readStoredReport(row.report);
}

/** The one choice of the latest report, for Overview, the Technical issues view and Settings, with the window's measured
 *  weeks. The deep report is read only where no weekly week has one, because it is the whole stored report. */
export async function standingReport(site: { siteId: string; timeZone: string }): Promise<{ measured: readonly string[]; report: WeekReport | null }> {
  const weeks = windowWeeks(clock(), site.timeZone);
  const scans = await readWeekScans({ siteId: site.siteId, weekStarts: weeks });
  const measured = weeks.filter((week) => scans.get(week)?.report != null);
  const latest = measured.at(-1);
  return { measured, report: latest === undefined ? await readDeepReport(site.siteId) : (scans.get(latest)?.report ?? null) };
}
