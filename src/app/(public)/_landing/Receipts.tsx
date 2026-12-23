// What the same work costs from an agency, by yourself and with ReachKit, as three receipts.
import type React from "react";
import { offerSlots } from "@/lib/account/offer/launch";
import { now } from "@/lib/config/now";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { FLOAT } from "@/ui/lift";
import { HOW_FACTS } from "../_how/facts";
import { AGENCY_BENCHMARK } from "../_how/specimen";
import { phased, slotsOf } from "../scan/[domain]/_modules/pricing";

type Item = readonly [job: CopyKey, value: CopyKey];

const AGENCY: readonly Item[] = [
  ["landing.cost.research", "landing.cost.billed"],
  ["landing.cost.choose", "landing.cost.billed"],
  ["landing.cost.write", "landing.cost.billed"],
  ["landing.cost.publish", "landing.cost.billed"],
  ["landing.cost.report", "landing.cost.billed"],
  ["landing.cost.calls", "landing.cost.yours"],
  ["landing.cost.review", "landing.cost.yours"],
];
const DIY: readonly Item[] = [
  ["landing.cost.research", "landing.cost.evening"],
  ["landing.cost.choose", "landing.cost.evening"],
  ["landing.cost.write", "landing.cost.weekend"],
  ["landing.cost.publish", "landing.cost.weekend"],
  ["landing.cost.results", "landing.cost.iftime"],
  ["landing.cost.tool", "landing.cost.extra"],
];
const OURS: readonly Item[] = [
  ["landing.cost.ours.research", "landing.cost.included"],
  ["landing.cost.choose", "landing.cost.included"],
  ["landing.cost.ours.write", "landing.cost.included"],
  ["landing.cost.ours.publish", "landing.cost.included"],
  ["landing.cost.ours.answers", "landing.cost.included"],
  ["landing.cost.ours.mail", "landing.cost.included"],
  ["landing.cost.ours.time", "landing.cost.ours.time.value"],
  ["landing.cost.ours.contract", "landing.cost.ours.contract.value"],
];

const Rule = (): React.JSX.Element => <hr aria-hidden className="border-base-content border-dashed" />;

function Receipt(p: { name: CopyKey; items: readonly Item[]; total: React.ReactNode; ours?: boolean; children: React.ReactNode }): React.JSX.Element {
  return (
    <li className={`card bg-base-100 relative min-w-0 flex-1 gap-4 rounded-none p-7 font-mono text-sm ${FLOAT} ${p.ours ? "ring-primary ring-2" : "lg:mt-8 lg:-rotate-1"}`}>
      <h3 className="text-center font-mono text-xs font-normal tracking-[0.3em] uppercase">{copy(p.name)}</h3>
      <Rule />
      <ul className="flex flex-col gap-2.5">
        {p.items.map(([job, value]) => (
          <li key={job} className="flex items-baseline gap-2">
            <span className="min-w-0">{copy(job, HOW_FACTS)}</span>
            <span aria-hidden className="border-base-300 min-w-4 flex-1 border-b border-dotted" />
            <span className={`shrink-0 font-semibold ${p.ours ? "text-success" : ""}`}>{copy(value)}</span>
          </li>
        ))}
      </ul>
      <Rule />
      <p className="flex items-baseline justify-between gap-2 text-base font-bold">
        <span className="min-w-0">{copy("landing.cost.total")}</span>
        <span className="text-end text-2xl">{p.total}</span>
      </p>
      <p className="text-base-content/70 text-xs empty:hidden">{p.children}</p>
      {p.ours ? (
        <p className="badge badge-outline badge-success badge-lg bg-base-100 absolute -top-4 -right-3 h-auto rotate-6 rounded-md border-4 px-3 py-1 font-mono text-sm font-bold tracking-widest uppercase">
          {copy("landing.cost.ours.refund", offerSlots(now()))}
        </p>
      ) : null}
    </li>
  );
}

export function Receipts(): React.JSX.Element {
  const { fee, providers, year, url } = AGENCY_BENCHMARK;
  return (
    // The side and bottom padding hold the tilted bills' corners inside the list.
    <ul className="mt-6 flex w-full flex-col items-stretch gap-8 lg:flex-row lg:items-start lg:px-2 lg:pb-1">
      <Receipt name="how.value.agency" items={AGENCY} total={<span className="whitespace-nowrap">{fee}</span>}>
        <a href={url} className="link" target="_blank" rel="noopener">
          {copy("landing.cost.agency.source", { providers, year })}
        </a>
      </Receipt>
      <Receipt name="how.value.diy" items={DIY} total={copy("landing.cost.diy.total")}>
        {copy("landing.cost.diy.line")}
      </Receipt>
      <Receipt
        ours
        name="chrome.wordmark"
        items={OURS}
        total={phased((arm) => {
          const s = slotsOf(arm);
          return arm.ends === null ? (
            s.price
          ) : (
            <>
              <span className="sr-only">{copy("offer.banner.standard", s)} </span>
              <s aria-hidden className="text-base-content/70 me-2 text-base font-normal">
                {s.standardPrice}
              </s>
              {s.price}
            </>
          );
        })}
      >
        {phased((arm) => (arm.ends === null ? null : copy("landing.cost.ours.line", slotsOf(arm))))}
      </Receipt>
    </ul>
  );
}
