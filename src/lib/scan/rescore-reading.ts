// The re-score summary's account of the business's reading: what stored
// profiles gain, what stays unread, and which markets are withdrawn because
// they were read off no words of the site's own (`rescore-blank.ts`).
import { HOME_WORDLESS } from "@/lib/measure/blank-page";
import { BOT_PROTECTION } from "@/lib/measure/challenge";
import type { KeptRow } from "./rescore-row";

/** How many stored profiles gain each part of the business's reading, what they gain, and which stay unread. */
export function readingLines(rows: readonly KeptRow[], sites: readonly { domain: string; because: string }[]): string[] {
  const of = (because: string) => sites.filter((w) => w.because === because).length;
  const named = [...new Set(sites.map((w) => w.domain))].sort();
  const profiled = rows.filter((row) => row.profile !== null);
  const gain = (key: "offerings" | "kind" | "reach") => profiled.filter((row) => row.gains[key] !== undefined);
  const tally = (values: readonly string[]): string =>
    [...values.reduce((m, v) => m.set(v, (m.get(v) ?? 0) + 1), new Map<string, number>())]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([v, n]) => `${v} ${n}`)
      .join(", ") || "none";
  // A profile that holds neither the field nor gains it: what the card says
  // is not read yet.
  const unread = (key: "kind" | "reach"): string[] => [
    ...new Set(
      profiled
        .filter((row) => !row.profile![key] && row.gains[key] === undefined)
        .map((row) => row.shown)
    ),
  ];
  const lines = gain("offerings").map((row) => row.gains.offerings!.length);
  const several = [...new Set(gain("offerings").filter((row) => row.gains.offerings!.length > 1).map((row) => `${row.shown} (${row.gains.offerings!.join(" · ")})`))];
  const count = (pred: (row: KeptRow) => boolean): number => rows.filter(pred).length;
  const kindUnread = unread("kind");
  const reachUnread = unread("reach");
  return [
    `- Scans with a stored profile: ${profiled.length} of ${rows.length}`,
    `- Gain their lines: ${lines.length} (one line ${lines.filter((n) => n === 1).length}, several ${lines.filter((n) => n > 1).length})${several.length === 0 ? "" : ` — ${several.join(", ")}`}`,
    `- Gain a kind: ${gain("kind").length} (${tally(gain("kind").map((row) => row.gains.kind!))})`,
    `- Gain a reach: ${gain("reach").length} (${tally(gain("reach").map((row) => row.gains.reach!))})`,
    `- Kind left unread, as nothing stored decides it: ${kindUnread.length === 0 ? "none" : kindUnread.join(", ")}`,
    `- Reach left unread, as nothing stored decides it: ${reachUnread.length === 0 ? "none" : reachUnread.join(", ")}`,
    `- Market withdrawn, read off no words of the site's: ${count(withdrawn())} (a protection's page: ${count(withdrawn(BOT_PROTECTION))}; a home page that says nothing: ${count(withdrawn(HOME_WORDLESS))})${withdrawnDomains(rows)}`,
    `- Paid sites' market withdrawn, read off no words of the site's: ${sites.length} (a protection's page: ${of(BOT_PROTECTION)}; a home page that says nothing: ${of(HOME_WORDLESS)})${named.length === 0 ? "" : `: ${named.join(", ")}`}`,
    ...[BOT_PROTECTION, HOME_WORDLESS].map((because) => scoreWithdrawnLine(rows, because)),
  ];
}

/** The reports whose shown score this pass withdraws, as their market was read off no words of the site's own. */
function scoreWithdrawnLine(rows: readonly KeptRow[], because: string): string {
  const off = rows.filter(({ before, after }) => before.score !== null && after.score === null && after.presenceUnread === because);
  const domains = [...new Set(off.map((row) => row.shown))].sort();
  return `- Score withdrawn (market not measured: ${because}): ${off.length} — ${domains.length === 0 ? "none" : domains.join(", ")}`;
}

/** Whether a row's market is withdrawn, for `because` where given. */
function withdrawn(because?: string): (row: KeptRow) => boolean {
  return (row) => row.withdrawn !== null && (because === undefined || row.withdrawn === because);
}

/** The domains whose market is withdrawn, so a dry run names them. */
function withdrawnDomains(rows: readonly KeptRow[]): string {
  const domains = [...new Set(rows.filter(withdrawn()).map((row) => row.shown))].sort();
  return domains.length === 0 ? "" : `: ${domains.join(", ")}`;
}
