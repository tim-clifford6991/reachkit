// The re-score's summary: every stored scan before and after, the totals, and what was not recomputed.
import type { RehomedSite } from "./rescore";
import type { ProfileNameWrite, RescoreOptions } from "./rescore-port";
import { readingLines } from "./rescore-reading";
import type { KeptMembers, KeptRow } from "./rescore-row";

/** What the sites' own part of a run read and moved. */
export interface SitesRead {
  read: number;
  moved: readonly { domain: string; moved: RehomedSite["moved"] }[];
  withdrawn: readonly { domain: string; because: string }[];
}

function scoreText({ score, estimate: e }: KeptMembers): string {
  if (score === null) return "—";
  return e === undefined ? String(score) : `${score} (${e.low}–${e.high}, ${e.confidence})`;
}

const bandText = (m: KeptMembers): string => m.band ?? "—";
const rivalsText = (m: KeptMembers): string => (m.rivals === null ? "—" : m.rivals.join(", ") || "none");

function moved(before: string, after: string): string {
  return before === after ? before : `**${before} → ${after}**`;
}

function cell(text: string): string {
  return text.replace(/\|/g, "\\|");
}

function table(rows: readonly KeptRow[]): string[] {
  const lines = [
    "| Scan | Domain | Tier | Date | Score | Band | F/A/P | Limiting | Rivals | Status | Moves |",
    "|---|---|---|---|---|---|---|---|---|---|---|",
  ];
  for (const { before: b, after: a, ...row } of rows) {
    lines.push(
      `| ${row.id.slice(0, 8)} | ${row.shown} | ${row.tier} | ${row.createdAt.slice(0, 10)} | ${moved(scoreText(b), scoreText(a))} | ${moved(bandText(b), bandText(a))} | ${moved(b.factors, a.factors)} | ${moved(b.limiting, a.limiting)} | ${cell(moved(rivalsText(b), rivalsText(a)))} | ${moved(...row.status)} | ${row.changed.join(", ") || "nothing"} |`
    );
  }
  return lines;
}

function totals(rows: readonly KeptRow[], unreadable: readonly { id: string; because: string }[]): string[] {
  const deltas: number[] = [];
  let unscored = 0;
  let scored = 0;
  for (const { before: b, after: a } of rows) {
    if (b.score !== null && a.score === null) unscored += 1;
    else if (b.score === null && a.score !== null) scored += 1;
    else if (b.score !== null && a.score !== null && b.score !== a.score) deltas.push(a.score - b.score);
  }
  const count = (pred: (row: KeptRow) => boolean): number => rows.filter(pred).length;
  const touched = (name: string) => (row: KeptRow) => row.changed.some((path) => path.split(".")[0] === name);
  const up = deltas.filter((d) => d > 0);
  const down = deltas.filter((d) => d < 0);
  return [
    `- Scans read: ${rows.length}; not readable by this build: ${unreadable.length}`,
    `- Scans that change: ${count((row) => row.moves)}`,
    `- Score moves on ${deltas.length}: ${up.length} up (${up.join(", ") || "none"}), ${down.length} down (${down.join(", ") || "none"})`,
    `- Score becomes unmeasured (no number): ${unscored}; becomes measured: ${scored}`,
    `- Band changes: ${count((row) => row.before.band !== row.after.band)}`,
    `- Rivals change: ${count(touched("rivals"))}; presence card: ${count(touched("presence"))}; AI answers: ${count(touched("aiAnswers"))}; coherence: ${count(touched("coherence"))}; free page cleared: ${count(touched("freePage"))}`,
    `- Verdict rewritten without a score move (factors, limiting factor or unread inputs): ${count((row) => touched("verdict")(row) && scoreText(row.before) === scoreText(row.after))}`,
    `- Status changes: ${count((row) => row.status[0] !== row.status[1])}`,
  ];
}

function keptLines(rows: readonly KeptRow[], unreadable: readonly { id: string; because: string }[]): string[] {
  const byReason = new Map<string, string[]>();
  for (const { id, shown, kept } of rows) {
    for (const reason of kept) byReason.set(reason, [...(byReason.get(reason) ?? []), `${shown} (${id.slice(0, 8)})`]);
  }
  const lines = [
    "- Answerability on a free scan, and on a paid scan that ledgered no read of its own: its stored value stands.",
  ];
  for (const [reason, scans] of byReason) lines.push(`- ${reason}: ${scans.length} — ${scans.join(", ")}`);
  for (const u of unreadable) lines.push(`- ${u.id.slice(0, 8)}: not readable by this build — ${u.because}`);
  return lines;
}

export function summaryOf(a: {
  o: RescoreOptions;
  rows: readonly KeptRow[];
  unreadable: readonly { id: string; because: string }[];
  sites: SitesRead;
  profiles: number;
  renamed: readonly ProfileNameWrite[];
  written: { scans: number; left: readonly string[]; names: number } | null;
  read: { read: number; refresh: number } | undefined;
}): string {
  return [
    `# Re-score of ${a.rows.length + a.unreadable.length} stored scans, by ${a.o.version}, ${a.o.apply ? "applied" : "dry run"} at ${a.o.at.toISOString()}`,
    "",
    "Before → after where it moves. F/A/P are Foundations, Answerability and Presence; — is unmeasured.",
    "",
    ...table(a.rows),
    "",
    "## Totals",
    "",
    ...totals(a.rows, a.unreadable),
    ...(a.read === undefined
      ? []
      : [`- read ≈ ${(a.read.read / 1e6).toFixed(2)} MB (facts refresh ≈ ${(a.read.refresh / 1e6).toFixed(2)} MB), est.: the JSON length of the rows this run downloaded`]),
    ...(a.written === null
      ? ["- Written: nothing (a dry run)"]
      : [
          `- Written: ${a.written.scans} scans and ${a.sites.moved.length} site rival sets; left alone because the report changed after it was read: ${a.written.left.length}${a.written.left.length === 0 ? "" : ` — ${a.written.left.map((id) => id.slice(0, 8)).join(", ")}`}`,
        ]),
    "",
    "## Not fully recomputed",
    "",
    ...keptLines(a.rows, a.unreadable),
    "",
    "## The business's reading (issue 1470)",
    "",
    ...readingLines(a.rows, a.sites.withdrawn),
    "",
    "## Site rival sets",
    "",
    ...(a.sites.moved.length === 0
      ? [`- ${a.sites.read} read; none moves.`]
      : a.sites.moved.map(({ domain, moved }) => `- ${domain}: ${moved.map((m) => `${m.name} ${m.from} → ${m.to ?? "dropped"}`).join("; ")}`)),
    "",
    "## Site profiles",
    "",
    `- ${a.profiles} read. Products, claims and voice are model answers over the pages read; none is asked again. A business's lines, kind and reach are its scan's profile's, above.`,
    ...(a.renamed.length === 0
      ? ["- Every stored name already reads as itself."]
      : [
          `- Names read again by the name rule (issue 1479), ${a.written === null ? "not written (a dry run)" : `${a.written.names} written`}: ${a.renamed.map((n) => `${n.domain} "${n.from}" → ${n.to === null ? "none" : `"${n.to}"`}`).join(", ")}`,
        ]),
  ].join("\n");
}
