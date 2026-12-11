// The three ways to get pages written, side by side, and what each costs a
// month. How it works and Pricing draw the same comparison.
import type React from "react";
import { Building2, Clock4, Sparkles, User } from "lucide-react";
import { priceAt } from "@/lib/account/offer/launch";
import { builtAt } from "../_chrome/built-at";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { AGENCY_BENCHMARK } from "./specimen";

const ICON = { size: 20, strokeWidth: 1.75, "aria-hidden": true } as const;

/** The five jobs every way has to do, in order. */
const JOBS: readonly CopyKey[] = [
  "how.value.job.research",
  "how.value.job.choose",
  "how.value.job.write",
  "how.value.job.publish",
  "how.value.job.check",
];

/** Each way's header tile and job chips: whose work it is reads at a glance, amber for yours, solid for ours. */
const WAYS = [
  { name: "how.value.diy", icon: User, jobs: "how.value.diy.jobs", time: "how.value.diy.time", cost: "how.value.diy.cost", chip: "badge-warning badge-soft" },
  { name: "how.value.agency", icon: Building2, jobs: "how.value.agency.jobs", time: "how.value.agency.time", cost: "how.value.agency.cost", chip: "badge-ghost" },
  { name: "chrome.wordmark", icon: Sparkles, jobs: "how.value.ours.jobs", time: "how.value.ours.time", cost: "landing.price.month", chip: "badge-primary" },
] as const;

const ROWS = ["jobs", "time", "cost"] as const;

/** The three ways side by side, with the agency fee's source under them. */
export async function ThreeWays(): Promise<React.JSX.Element> {
  const price = priceAt(await builtAt());
  const vars = { price, fee: AGENCY_BENCHMARK.fee, jobs: JOBS.length };
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-3">
        {WAYS.map((way) => {
          const Icon = way.icon;
          const mine = way.name === "chrome.wordmark";
          const diy = way.name === "how.value.diy";
          // The cost is a figure with its line under it; doing it yourself costs hours, so its figure is words.
          const figure = { "how.value.diy": copy("how.value.diy.cost.head"), "how.value.agency": AGENCY_BENCHMARK.fee, "chrome.wordmark": price }[way.name];
          return (
            <article key={way.name} className={`card bg-base-100 min-w-0 overflow-hidden border ${mine ? "border-primary" : "border-base-300"}`}>
              <div className={`flex items-center gap-2.5 border-b px-4.5 py-4 ${mine ? "bg-primary/10 border-primary/20" : "border-base-300"}`}>
                <span className={`rounded-field grid size-9 shrink-0 place-items-center ${mine ? "bg-primary text-primary-content" : "bg-base-200 text-base-content/70"}`}>
                  <Icon {...ICON} />
                </span>
                <h3 className="text-base font-semibold">{copy(way.name)}</h3>
              </div>
              <div className="divide-base-200 flex flex-col divide-y px-4.5 pt-1.5 pb-4.5">
                {ROWS.map((row) => (
                  <div key={row} className="flex flex-col gap-1 py-2.5">
                    <p className="flex flex-col gap-0.5">
                      <span className="text-base-content/70 text-xs font-bold tracking-wider uppercase">{copy(`how.value.${row}` as CopyKey, vars)}</span>
                      {row === "cost" ? (
                        <span className={`flex items-center gap-1.5 font-bold ${diy ? "text-base" : mine ? "text-primary text-3xl leading-tight tabular-nums" : "text-xl leading-tight tabular-nums"}`}>
                          {diy ? <Clock4 size={16} strokeWidth={1.75} className="text-warning" aria-hidden /> : null}
                          {figure}
                        </span>
                      ) : null}
                      <span className={`text-sm ${row === "cost" ? "" : "font-semibold"}`}>{copy(row === "cost" ? way.cost : way[row], vars)}</span>
                    </p>
                    {row === "jobs" ? (
                      <ul className="flex flex-wrap gap-1">
                        {JOBS.map((job) => (
                          <li key={job} className={`badge badge-sm font-semibold ${way.chip}`}>
                            {copy(job)}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ))}
              </div>
            </article>
          );
        })}
      </div>
      <p className="text-base-content/70 text-sm">
        <a href={AGENCY_BENCHMARK.url} className="link" target="_blank" rel="noopener">
          {copy("how.value.source", { providers: AGENCY_BENCHMARK.providers, year: AGENCY_BENCHMARK.year })}
        </a>
      </p>
    </div>
  );
}
