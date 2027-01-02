// src/app/(public)/pricing/page.tsx — BUILD §4.1 module 6
//
// The one price surface away from any report (board Pricing): the head, the
// plan card full width under it, the comparison
// with the other ways, the questions asked before paying, and the Score
// Teaser for anyone not ready yet.
//
// Served static: a refused checkout's marker is read in the browser (`./refused.tsx`).
//
// The offer is `PricingCard`, the report's own component, so the two surfaces state the same price
// and one Start. Its control begins a scanless checkout and nothing is asked before it.
//
// No figure is typed: counts come from `_how/facts.ts` and the constants, and the
// price from the launch rule, by the reader's clock.
import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, Gift, Globe, ShieldCheck, TrendingUp, type LucideIcon } from "lucide-react";
import { Surface } from "@/ui/layout";
import { WEEK_PLAN } from "@/lib/config/constants";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { PricingCard, REFUSED_IN_QUERY } from "../scan/[domain]/_modules/pricing";
import { ThreeWays } from "../_how/compare";
import { Head } from "../_library/head";
import { START_ID } from "../_library/parts";
import { priced } from "../_library/priced";
import { PRICE_SLOT } from "../_library/product";
import { ScoreTeaser } from "../_offer/asks";
import { PUBLIC_ROUTE_SEO } from "../_seo/routes";
import { staticMetadata } from "../_seo/metadata";
import { startCheckout } from "./actions";
import { launchState, offerSlots, phaseAt } from "@/lib/account/offer/launch";
import { ByLaunch } from "../_chrome/launch-leaf";
import { now } from "@/lib/config/now";

export function generateMetadata(): Metadata {
  return staticMetadata(PUBLIC_ROUTE_SEO.pricing);
}

// Equal to `expireTime`: a reader without scripts sees a price at most an hour older than the price checkout charges.
export const revalidate = 3600;

const OFFER = "#offer";

const INNER = "rise mx-auto w-full max-w-6xl px-4";
const LEAD = "text-base-content/70 max-w-2xl text-lg";

const weekPages = { weekPages: WEEK_PLAN.days };

/** One section: its title, then what it shows. */
function Section(p: {
  id: string;
  title: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  const heading = `${p.id}-h`;
  return (
    <section
      id={p.id}
      aria-labelledby={heading}
      className="border-base-300 border-t py-12 lg:py-20"
    >
      <div className={`${INNER} grid grid-cols-1 items-start gap-8`}>
        <h2 id={heading}>{p.title}</h2>
        {p.children}
      </div>
    </section>
  );
}

type Question = { q: CopyKey; a: CopyKey; icon: LucideIcon; vars?: Record<string, string | number>; phased?: true };

/** The questions whose answer turns with the phase: each sale's own words, none at the standing price. */
function phased(): readonly Question[] {
  const vars = offerSlots(now());
  const phase = phaseAt(now()).phase;
  if (phase === "standing") return [];
  const rise: Question = { q: "pricing.faq.rise.q", a: "pricing.faq.rise.a.launch", icon: TrendingUp, vars, phased: true };
  return [rise, { q: "pricing.faq.return.q", a: "pricing.faq.return.a", icon: CalendarClock, vars, phased: true }];
}

/** The questions about money, refund and the plan; those about the work are answered on How it works. */
function questions(): readonly Question[] {
  return [
    { q: "landing.faq.trial.q", a: "turn.trial", icon: Gift },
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
          note: "full-width bands: the head, the price card, the comparison, the questions, the score ask; each capped at max-w-6xl",
        },
        medium: { kind: "same-as-below" },
        wide: { kind: "same-as-below" },
      }}
    >
      <main className="flex flex-col">
        <section id="top" aria-labelledby="top-h" className={`${INNER} py-12 lg:pt-8 lg:pb-16`}>
          <Head
            id="top-h"
            top={<p className="eyebrow">{copy("chrome.nav.pricing")}</p>}
            title={copy("pricing.title")}
            mark={copy("pricing.title.mark")}
            lead={<p className={LEAD}>{copy("pricing.subline", weekPages)}</p>}
          />
          {/* Full width under the head, so Start sits near the top of the page at every width. */}
          <div className="mt-8 lg:mt-6">
            <PricingCard startAction={startCheckout.bind(null, "pricing")} refused={REFUSED_IN_QUERY} firstStep={`#${START_ID}`} firstPage={false} />
          </div>
        </section>

        <Section id="compare" title={priced(copy("pricing.compare.title", { price: PRICE_SLOT }))}>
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
              // A sale's questions go at its end.
              return item.phased === true ? <ByLaunch key={item.q} served={launchState(now())} launch={question} after={null} /> : question;
            })}
          </div>
          <Link href="/how-it-works#faq" prefetch={false} className="link link-primary inline-flex min-h-6 items-center self-start justify-self-start">
            {copy("pricing.faq.more")}
          </Link>
          <Link href="/website-setup" prefetch={false} className="link link-primary inline-flex min-h-6 items-center self-start justify-self-start">
            {copy("landing.hero.website")}
          </Link>
        </Section>

        <div className={`${INNER} pb-16`}>
          <ScoreTeaser offer={OFFER} />
        </div>
      </main>
    </Surface>
  );
}
