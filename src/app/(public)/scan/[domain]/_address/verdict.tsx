// The report's score strip and its read-as block (SPEC §2, boards OfferReport): the score with its band and range, the biggest gap and the
// split open as bars, drawn from the same tenths as the figure beside each, so the two cannot disagree. The unmeasured arm draws the dash,
// no band and one line per part with no value.
import type React from "react";
import { Languages, MapPin, Tag, type LucideIcon } from "lucide-react";
import { BAND_TONE } from "@/ui/bands";
import type { Tone } from "@/ui/types";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { LIMITING_LINES, SCORE_BANDS } from "@/lib/presentation/bands";
import { shownLimitingOf, type ShownFactor, type Verdict } from "@/lib/measure/verdict";
import type { Measured } from "@/lib/measure/measured";
import { shownReading } from "@/lib/scan/shown-score";
import { dash, Num, unmeasuredLineFor } from "./measured";

/** One reading in "We read you as": what it is, who buys, where it sells,
 *  and the market measured. */
export type ReadAsChip = { kind: "what" | "buyer" | "where" | "measured"; text: string };

// One icon per concept, as board PubReport v36 draws them (E29): MapPin is where it sells, and the buyer takes none because Users means competitors.
const READ_AS_ICON: Record<ReadAsChip["kind"], LucideIcon | null> = { what: Tag, buyer: null, where: MapPin, measured: Languages };

/** A bar's own name, for the `{what}` slot of the two unmeasured lines and
 *  for its own label. */
const FACTOR_NAMES: Readonly<Record<ShownFactor, CopyKey>> = Object.freeze({
  foundations: "verdict.factor.foundations",
  answerability: "verdict.factor.answerability",
  google: "verdict.factor.google",
  ai: "verdict.factor.ai",
  presence: "verdict.factor.presence",
});

/** Display order only, AI before Google; the score and its biggest gap do not read it. */
function barsOf(verdict: Verdict): readonly { factor: ShownFactor; value: Measured<number> }[] {
  const own = [
    { factor: "foundations", value: verdict.factors.foundations },
    { factor: "answerability", value: verdict.factors.answerability },
  ] as const;
  return verdict.halves === undefined
    ? [...own, { factor: "presence", value: verdict.factors.presence }]
    : [...own, { factor: "ai", value: verdict.halves.ai }, { factor: "google", value: verdict.halves.google }];
}

/** The factors are 0–100; the header speaks in tenths. */
const TENTHS = 10;

export const BADGE_TONE: Readonly<Record<Tone, string>> = Object.freeze({
  accent: "badge-primary",
  ok: "badge-success",
  warn: "badge-warning",
  bad: "badge-error",
  neutral: "badge-ghost",
});

const TEXT_TONE: Readonly<Record<Tone, string>> = Object.freeze({
  accent: "text-primary",
  ok: "text-success",
  warn: "text-warning",
  bad: "text-error",
  neutral: "text-base-content",
});

/** One line per factor with no value, naming which of the two reasons
 *  applies. The count follows `Verdict.missing` exactly. */
function MissingFactors(p: { verdict: Verdict }): React.JSX.Element | null {
  if (p.verdict.missing.length === 0) return null;
  return (
    <div className="flex flex-col gap-1 text-sm">
      {p.verdict.missing.map((m) => (
        <p key={m.factor}>
          {copy(unmeasuredLineFor({ kind: "unmeasured", reason: m.reason, at: p.verdict.measuredAt }), {
            what: copy(FACTOR_NAMES[m.factor]),
          })}
        </p>
      ))}
    </div>
  );
}

/** `n/10`, composed in TypeScript: a numeric format, not a sentence. */
function ratioOfTen(tenths: number): string {
  return `${tenths}/${TENTHS}`;
}

/** One part's bar on one line: its name, the bar, its value in tenths. The part holding the score down draws in `error`, beside its name
 *  and value and never instead of them. A part with no value draws an empty track: a bar at zero would claim a measured zero. */
function DriverBar(p: { factor: ShownFactor; value: Measured<number>; limiting: boolean }): React.JSX.Element {
  const name = copy(FACTOR_NAMES[p.factor]);
  const tenths = p.value.kind === "unmeasured" ? null : Math.round(p.value.value / TENTHS);
  return (
    <li className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_2.5rem] items-center gap-3 text-sm">
      <span className="font-semibold">{name}</span>
      {tenths === null ? (
        <span className="bg-base-200 h-1.5 rounded-full" aria-hidden />
      ) : (
        <progress className={`progress h-1.5 ${p.limiting ? "progress-error" : "progress-primary"}`} value={tenths} max={TENTHS} aria-label={name} />
      )}
      <span className={`text-end ${p.limiting ? "text-error font-semibold" : "text-base-content/70"}`}>
        <Num unmeasured={tenths === null}>{tenths === null ? dash() : ratioOfTen(tenths)}</Num>
      </span>
    </li>
  );
}

/** The biggest gap: its title and its one line. */
function GapCard(p: { factor: ShownFactor }): React.JSX.Element {
  const lines = LIMITING_LINES[p.factor];
  return (
    <div className="rounded-box flex min-w-0 flex-col gap-0.5 bg-(--warn-bg) px-4 py-3 text-sm" data-testid="report-gap">
      <p className="text-warning font-semibold">{copy(lines.title)}</p>
      <p>{copy(lines.line)}</p>
    </div>
  );
}

/** The score strip across the first screen (board OfferReport): the Visibility Score with its band and range, the biggest gap, the split
 *  open as four bars, then `counts`. An unmeasured score is the dash and the no-score lines, never a figure. */
export function ScoreStrip(p: { verdict: Verdict; rescored?: { on: string; before: number }; counts: React.ReactNode }): React.JSX.Element {
  const { verdict } = p;
  const limiting = shownLimitingOf(verdict);
  const shown = shownReading({ verdict }, verdict.measuredAt);
  const bars = barsOf(verdict);
  return (
    <section aria-labelledby="score-h" className="card card-border bg-base-100 col-span-full" data-testid="report-score">
      <div className="card-body grid gap-5 p-5 md:grid-cols-2 xl:grid-cols-[auto_minmax(0,1fr)_auto] xl:items-center">
        <div className="flex min-w-0 flex-wrap items-start gap-4">
          <div className="flex flex-col gap-1">
            <h2 id="score-h" className="eyebrow">
              {copy("verdict.score.label")}
            </h2>
            {shown.kind === "unmeasured" ? (
              <span className="text-5xl leading-none">
                <Num unmeasured figure>
                  {dash()}
                </Num>
              </span>
            ) : (
              <>
                <p className="flex items-baseline gap-2">
                  <span className={`text-6xl leading-none ${TEXT_TONE[BAND_TONE[shown.value.band]]}`}>
                    <Num figure>{shown.value.score}</Num>
                  </span>
                  <span className="text-base-content/70 text-sm">{copy("verdict.score.of")}</span>
                </p>
                <p className="flex flex-wrap items-center gap-2 text-sm">
                  <span className={`badge badge-soft badge-sm ${BADGE_TONE[BAND_TONE[shown.value.band]]}`}>{copy(SCORE_BANDS[shown.value.band])}</span>
                  {verdict.estimate === undefined ? null : (
                    <span className="text-base-content/70" data-testid="verdict-estimate">
                      {copy("verdict.estimate.range", { low: String(verdict.estimate.low), high: String(verdict.estimate.high) })}
                    </span>
                  )}
                </p>
                {p.rescored === undefined ? null : (
                  <p className="text-base-content/70 text-sm" data-testid="verdict-rescored">
                    <Num phrase>{copy("verdict.rescored", { date: p.rescored.on, before: String(p.rescored.before) })}</Num>
                  </p>
                )}
              </>
            )}
          </div>
          {limiting === null ? <MissingFactors verdict={verdict} /> : <GapCard factor={limiting} />}
        </div>
        <div className="flex min-w-0 flex-col gap-2" data-testid="verdict-split">
          <h3 className="text-sm font-semibold">{copy("verdict.score.split")}</h3>
          <ul className="flex flex-col gap-1.5">
            {bars.map((bar) => (
              <DriverBar key={bar.factor} factor={bar.factor} value={bar.value} limiting={bar.factor === limiting} />
            ))}
          </ul>
        </div>
        {p.counts}
      </div>
    </section>
  );
}

/** Below the first screen: that the report is ReachKit's, and what the scan read the business as with how the market was read. */
export function ReadAsBlock(p: {
  /** What the scan read the business as, one badge each, already worded. */
  readAs: readonly ReadAsChip[];
  /** The lines that say how the market was read, under what we read. */
  notes?: React.ReactNode;
  /** That the report is ReachKit's, not the business's. */
  independent: string;
}): React.JSX.Element {
  return (
    <div id="read-as" className="col-span-full flex scroll-mt-20 flex-col items-start gap-2" data-testid="report-read-as">
      <p className="text-base-content/70 text-xs">{p.independent}</p>
      <span className="text-base-content/70 text-sm">{copy("report.read.as.title")}</span>
      {/* The market measured takes its own line, as the board draws it: then the line
          a chip falls to does not hang on whether the 600 face has arrived yet. */}
      <ul className="flex flex-wrap gap-1.5 after:order-1 after:basis-full">
        {p.readAs.map(({ kind, text }) => {
          const Icon = READ_AS_ICON[kind];
          return (
            <li key={text} className={`badge border-base-300 bg-base-100 h-auto min-h-7 px-3 py-0.5 font-semibold whitespace-normal ${kind === "measured" ? "order-2" : ""}`}>
              {Icon === null ? null : <Icon size={14} strokeWidth={1.75} className="shrink-0" aria-hidden />}
              {text}
            </li>
          );
        })}
      </ul>
      {p.notes}
    </div>
  );
}
