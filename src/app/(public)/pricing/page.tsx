// src/app/(public)/pricing/page.tsx — BUILD §4.1 module 6, REQ-021 c4/c5 (issue #19)
//
// The one price surface away from any report (board Pricing): the head with
// the free report's link, the plan card full width under it, the comparison
// with the other ways, the questions asked before paying, and the free scan
// for anyone not ready yet.
//
// Served static (owner R-B, 2026-11-07): a refused checkout's marker is read
// in the browser (`./refused.tsx`).
//
// The offer is `PricingCard`, the report's own component, so the two
// surfaces state the same price and one Start (REQ-021 c4). Its control begins a scanless checkout and nothing is asked before it.
// The scan field at the foot is the landing's own form, a second path that
// asks for a website and never for an account.
//
// No figure is typed: counts come from `_how/facts.ts` and the constants, and the
// price from the launch rule at build.
import React from "react";
import type { Metadata } from "next";
import { Award, CircleStop, Clock4, Gift, Globe, Pen, ShieldCheck, Store, TrendingUp, Undo2, type LucideIcon } from "lucide-react";
import { Surface } from "@/ui/layout";
import { WEEK_PLAN } from "@/lib/config/constants";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { PricingCard, REFUSED_IN_QUERY } from "../scan/[domain]/_modules/pricing";
import { ScanForm } from "../_landing/ScanForm";
import { scanFormWords } from "../_landing/scan-form-words";
import { HOW_FACTS as F } from "../_how/facts";
import { ThreeWays } from "../_how/compare";
import { Head } from "../_library/head";
import { PUBLIC_ROUTE_SEO } from "../_seo/routes";
import { staticMetadata } from "../_seo/metadata";
import { startCheckout } from "./actions";
import { launchState, offerSlots, phaseAt, priceAt } from "@/lib/account/offer/launch";
import { ByLaunch, ByPlaces } from "../_chrome/launch-leaf";
import { now } from "@/lib/config/now";

export const metadata: Metadata = staticMetadata(PUBLIC_ROUTE_SEO.pricing);

/** The anchor of the closing field, which the head links to. */
const START_ID = "start";

const INNER = "mx-auto w-full max-w-6xl px-4";
const LEAD = "text-base-content/70 max-w-2xl text-lg";

const price = (): string => priceAt(now());
const weekPages = { weekPages: WEEK_PLAN.days };

/** One section: its eyebrow and title, then what it shows. */
function Section(p: {
  id: string;
  eyebrow?: string;
  title: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const heading = `${p.id}-h`;
  return (
    <section
      id={p.id}
      aria-labelledby={heading}
      className="border-base-300 scroll-mt-16 border-t py-12 lg:py-20"
    >
      <div className={`${INNER} grid grid-cols-1 items-start gap-8`}>
        <div className="flex flex-col gap-3">
          {p.eyebrow === undefined ? null : <p className="eyebrow">{p.eyebrow}</p>}
          <h2 id={heading}>{p.title}</h2>
        </div>
        {p.children}
      </div>
    </section>
  );
}

type Question = { q: CopyKey; a: CopyKey; icon: LucideIcon; vars?: Record<string, string | number>; phased?: true };

/** The questions whose answer turns with the phase: each sale's own words, none at the standing price. */
function phased(): readonly Question[] {
  const s = offerSlots(now());
  const vars = { ...s, nextPrice: s.listPrice };
  const phase = phaseAt(now()).phase;
  if (phase === "standing") return [];
  const rise: Question = { q: "pricing.faq.rise.q", a: phase === "launch" ? "pricing.faq.rise.a.launch" : "pricing.faq.rise.a", icon: TrendingUp, vars, phased: true };
  if (phase !== "launch") return [rise];
  return [rise, { q: "pricing.faq.return.q", a: "pricing.faq.return.a", icon: Undo2, vars, phased: true }, { q: "pricing.faq.places.q", a: "pricing.faq.places.a", icon: Award, vars, phased: true }];
}

/** The questions asked before paying, in the landing's words. */
function questions(): readonly Question[] {
  const landing = (id: string, icon: LucideIcon, vars?: Question["vars"]): Question => ({
    q: `landing.faq.${id}.q` as CopyKey,
    a: `landing.faq.${id}.a` as CopyKey,
    icon,
    vars,
  });
  return [
    landing("trial", Gift),
    landing("approve", Pen, { hours: F.windowHours }),
    landing("results", Clock4),
    { q: "landing.faq.stop.q", a: "landing.faq.stop.short", icon: CircleStop },
    landing("any", Store),
    { q: "pricing.faq.sites.q", a: "pricing.faq.sites.a", icon: Globe, vars: weekPages },
    ...phased(),
    { q: "pricing.faq.refund.q", a: "pricing.faq.refund.a", icon: ShieldCheck, vars: offerSlots(now()) },
  ];
}

export default function PricingPage(): React.JSX.Element {
  return (
    <Surface
      arms={{
        compact: {
          kind: "declared",
          note: "full-width bands: the head, the price card under it, the comparison, the questions, the closing card; each capped at max-w-6xl",
        },
        medium: { kind: "same-as-below" },
        wide: { kind: "same-as-below" },
      }}
    >
      <main className="flex flex-col">
        <section id="top" aria-labelledby="top-h" className={`${INNER} scroll-mt-16 py-12 lg:pt-8 lg:pb-16`}>
          <Head
            id="top-h"
            top={<p className="eyebrow">{copy("chrome.nav.pricing")}</p>}
            title={copy("pricing.title")}
            mark={copy("pricing.title.mark")}
            lead={
              <>
                <p className={LEAD}>{copy("pricing.subline", weekPages)}</p>
                {/* A link, not a button: the card's Start stays the section's one solid primary. */}
                <a href={`#${START_ID}`} className="link link-primary inline-flex min-h-6 items-center">
                  {copy("pricing.close.title")}
                </a>
              </>
            }
          />
          {/* Full width under the head, so Start sits near the top of the page at every width. */}
          <div className="mt-8 lg:mt-6">
            <PricingCard startAction={startCheckout} refused={REFUSED_IN_QUERY} />
          </div>
        </section>

        <Section id="compare" eyebrow={copy("pricing.compare.eyebrow")} title={copy("pricing.compare.title", { price: price() })}>
          <ThreeWays />
        </Section>

        <Section id="before" title={copy("pricing.faq.title")}>
          <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-2 lg:gap-x-4">
            {questions().map((item, i, all) => {
              const question = (
              <details
                key={item.q}
                // An odd last question spans both columns, so the grid has no hole.
                className={`collapse collapse-arrow card-border bg-base-100 min-w-0 ${all.length % 2 === 1 && i === all.length - 1 ? "lg:col-span-2" : ""}`}
              >
                {/* 20px above and below a 24px line: each question is at least a 64px target. */}
                <summary className="collapse-title flex items-center gap-3 py-5 leading-6 font-semibold">
                  <span className="rounded-field bg-primary/10 text-primary grid size-9 shrink-0 place-items-center">
                    <item.icon size={20} strokeWidth={1.75} aria-hidden />
                  </span>
                  {copy(item.q, item.vars)}
                </summary>
                <div className="collapse-content text-base-content/70 flex flex-col gap-2 ps-16 text-sm">
                  {/* An answer's line breaks are its paragraphs. */}
                  {copy(item.a, item.vars)
                    .split("\n")
                    .map((line) => (
                      <p key={line}>{line}</p>
                    ))}
                </div>
              </details>
              );
              // A sale's questions go at its end; the places question goes once every place is taken.
              const open = item.phased === true ? <ByLaunch key={item.q} served={launchState(now())} launch={question} after={null} /> : question;
              return item.q === "pricing.faq.places.q" ? <ByPlaces key={item.q} hold open={open} gone={null} /> : open;
            })}
          </div>
        </Section>

        <div className={`${INNER} pb-16`}>
          <section
            id={START_ID}
            aria-labelledby={`${START_ID}-h`}
            className="card card-border bg-primary/5 scroll-mt-16"
          >
            <div className="card-body items-center gap-4 px-5 py-10 text-center lg:px-10">
              <h2 id={`${START_ID}-h`} className="m-0 max-w-md">
                {copy("pricing.close.title")}
              </h2>
              <div className="w-full max-w-xl text-left">
                <ScanForm words={scanFormWords(copy("landing.start.cta"))} />
              </div>
              <p className="text-base-content/70 text-sm">{copy("landing.close.assurance")}</p>
            </div>
          </section>
        </div>
      </main>
    </Surface>
  );
}
