// What the same work costs from an agency, by yourself and with ReachKit, as three receipts.
import type React from "react";
import { copy, type CopyKey } from "@/lib/presentation/copy";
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

function Receipt(p: { name: CopyKey; items: readonly Item[]; total: React.ReactNode; ours?: boolean; children: React.ReactNode }): React.JSX.Element {
  return (
    <li className={`card bg-base-100 min-w-0 ${p.ours ? "border-primary border-2" : "card-border"}`}>
      <div className="card-body gap-3 p-5">
        <h3 className="text-center text-lg font-bold">{copy(p.name)}</h3>
        <table className="table table-sm">
          <tbody>
            {p.items.map(([job, value]) => (
              <tr key={job}>
                <th scope="row" className="px-0 font-normal">
                  {copy(job, HOW_FACTS)}
                </th>
                <td className={`px-0 text-end font-semibold ${p.ours ? "text-success" : ""}`}>{copy(value)}</td>
              </tr>
            ))}
            <tr>
              <th scope="row" className="px-0 text-base font-bold">
                {copy("landing.cost.total")}
              </th>
              <td className="px-0 text-end text-2xl font-bold">{p.total}</td>
            </tr>
          </tbody>
        </table>
        <p className="text-base-content/70 text-sm">{p.children}</p>
      </div>
    </li>
  );
}

export function Receipts(): React.JSX.Element {
  const { fee, providers, year, url } = AGENCY_BENCHMARK;
  return (
    <ul className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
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
        {phased((arm) => (arm.ends === null ? copy("offer.locked") : copy("landing.cost.ours.line", slotsOf(arm))))}
      </Receipt>
    </ul>
  );
}
