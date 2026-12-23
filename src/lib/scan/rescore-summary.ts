// The re-score's summary: every stored scan before and after, the totals, and what was not recomputed.
import type { ScoreFactorName } from "@/lib/measure/score";
import type { SiteWithdrawal } from "./rescore-blank";
import type { RehomedSite, RescoredMembers } from "./rescore";
import type { ProfileNameWrite, RescoreOptions, StoredProfileName, StoredSiteRow } from "./rescore-port";
import { readingLines } from "./rescore-reading";
import { moves, type Row } from "./rescore-row";
import { behind } from "./rescore-write";

const FACTORS: readonly ScoreFactorName[] = ["foundations", "answerability", "presence"];

function scoreText(m: RescoredMembers): string {
  const s = m.verdict.scoreAndBand;
  if (s.kind === "unmeasured") return "—";
  const e = m.verdict.estimate;
  return e === undefined ? String(s.value.score) : `${s.value.score} (${e.low}–${e.high}, ${e.confidence})`;
}

function bandText(m: RescoredMembers): string {
  const s = m.verdict.scoreAndBand;
  return s.kind === "unmeasured" ? "—" : s.value.band;
}

function factorsText(m: RescoredMembers): string {
  return FACTORS.map((f) => {
    const v = m.verdict.factors[f];
    return v.kind === "unmeasured" ? "—" : String(Math.round(v.value));
  }).join("/");
}

function limitingText(m: RescoredMembers): string {
  const l = m.verdict.limiting;
  return l.kind === "factor" ? l.factor : l.because;
}

function rivalsText(m: RescoredMembers): string {
  return m.rivals.kind === "unmeasured" ? "—" : m.rivals.value.map((r) => r.domain).join(", ") || "none";
}

function moved(before: string, after: string): string {
  return before === after ? before : `**${before} → ${after}**`;
}

function cell(text: string): string {
  return text.replace(/\|/g, "\\|");
}

function table(rows: readonly Row[]): string[] {
  const lines = [
    "| Scan | Domain | Tier | Date | Score | Band | F/A/P | Limiting | Rivals | Status | Moves |",
    "|---|---|---|---|---|---|---|---|---|---|---|",
  ];
  for (const { scan, report, result } of rows) {
    const b = result.before;
    const a = result.after;
    lines.push(
      `| ${scan.id.slice(0, 8)} | ${report.domain} | ${report.tier} | ${scan.createdAt.slice(0, 10)} | ${moved(scoreText(b), scoreText(a))} | ${moved(bandText(b), bandText(a))} | ${moved(factorsText(b), factorsText(a))} | ${moved(limitingText(b), limitingText(a))} | ${cell(moved(rivalsText(b), rivalsText(a)))} | ${moved(scan.status, result.status)} | ${result.changes.map((c) => c.path.join(".")).join(", ") || "nothing"} |`
    );
  }
  return lines;
}

function totals(rows: readonly Row[], unreadable: readonly { id: string; because: string }[]): string[] {
  const deltas: number[] = [];
  let unscored = 0;
  let scored = 0;
  for (const { result } of rows) {
    const b = result.before.verdict.scoreAndBand;
    const a = result.after.verdict.scoreAndBand;
    if (b.kind !== "unmeasured" && a.kind === "unmeasured") unscored += 1;
    else if (b.kind === "unmeasured" && a.kind !== "unmeasured") scored += 1;
    else if (b.kind !== "unmeasured" && a.kind !== "unmeasured" && b.value.score !== a.value.score) deltas.push(a.value.score - b.value.score);
  }
  const count = (pred: (row: Row) => boolean): number => rows.filter(pred).length;
  const touched = (prefix: string) => (row: Row) => row.result.changes.some((c) => c.path[0] === prefix);
  const up = deltas.filter((d) => d > 0);
  const down = deltas.filter((d) => d < 0);
  return [
    `- Scans read: ${rows.length}; not readable by this build: ${unreadable.length}`,
    `- Scans that change: ${count(moves)}; stored at an older report version: ${count(behind)}`,
    `- Score moves on ${deltas.length}: ${up.length} up (${up.join(", ") || "none"}), ${down.length} down (${down.join(", ") || "none"})`,
    `- Score becomes unmeasured (no number): ${unscored}; becomes measured: ${scored}`,
    `- Band changes: ${count((row) => bandText(row.result.before) !== bandText(row.result.after))}`,
    `- Rivals change: ${count(touched("rivals"))}; presence card: ${count(touched("presence"))}; AI answers: ${count(touched("aiAnswers"))}; coherence: ${count(touched("coherence"))}; free page cleared: ${count(touched("freePage"))}`,
    `- Verdict rewritten without a score move (factors, limiting factor or unread inputs): ${count((row) => touched("verdict")(row) && scoreText(row.result.before) === scoreText(row.result.after))}`,
    `- Status changes: ${count((row) => row.scan.status !== row.result.status)}`,
  ];
}

function keptLines(rows: readonly Row[], unreadable: readonly { id: string; because: string }[]): string[] {
  const byReason = new Map<string, string[]>();
  for (const { scan, report, result } of rows) {
    for (const reason of result.kept) byReason.set(reason, [...(byReason.get(reason) ?? []), `${report.domain} (${scan.id.slice(0, 8)})`]);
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
  rows: readonly Row[];
  unreadable: readonly { id: string; because: string }[];
  sites: readonly StoredSiteRow[];
  movedSites: readonly { site: StoredSiteRow; moved: RehomedSite }[];
  profiles: readonly StoredProfileName[];
  renamed: readonly ProfileNameWrite[];
  withdrawn: readonly SiteWithdrawal[];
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
          `- Written: ${a.written.scans} scans and ${a.movedSites.length} site rival sets; left alone because the report changed after it was read: ${a.written.left.length}${a.written.left.length === 0 ? "" : ` — ${a.written.left.map((id) => id.slice(0, 8)).join(", ")}`}`,
        ]),
    "",
    "## Not fully recomputed",
    "",
    ...keptLines(a.rows, a.unreadable),
    "",
    "## The business's reading (issue 1470)",
    "",
    ...readingLines(a.rows, a.withdrawn),
    "",
    "## Site rival sets",
    "",
    ...(a.movedSites.length === 0
      ? [`- ${a.sites.length} read; none moves.`]
      : a.movedSites.map(({ site, moved }) => `- ${site.domain}: ${moved.moved.map((m) => `${m.name} ${m.from} → ${m.to ?? "dropped"}`).join("; ")}`)),
    "",
    "## Site profiles",
    "",
    `- ${a.profiles.length} read. Products, claims and voice are model answers over the pages read; none is asked again. A business's lines, kind and reach are its scan's profile's, above.`,
    ...(a.renamed.length === 0
      ? ["- Every stored name already reads as itself."]
      : [
          `- Names read again by the name rule (issue 1479), ${a.written === null ? "not written (a dry run)" : `${a.written.names} written`}: ${a.renamed.map((n) => `${n.domain} "${n.from}" → ${n.to === null ? "none" : `"${n.to}"`}`).join(", ")}`,
        ]),
  ].join("\n");
}
