// How the product works, in public (board *How it works*, docs/DESIGN.md *How it works page*): the eight jobs in
// four steps, each with its example picture, one score ask and the price card.
//
// No figure is typed: every number is a slot filled from `_how/facts.ts`, and the example's own numbers come from
// `_how/specimen.ts`. It says once that pages are written with an AI model.
//
// A Server Component.
import type React from "react";
import type { Metadata } from "next";
import { Sparkles } from "lucide-react";
import { Surface } from "@/ui/layout";
import { CARD_LIFT } from "@/ui/lift";
import { copy } from "@/lib/presentation/copy";
import { measuredCountryLists } from "@/lib/locale/locales";
import { PUBLIC_ROUTE_SEO } from "../_seo/routes";
import { staticMetadata } from "../_seo/metadata";
import { startCheckout } from "../pricing/actions";
import { INDEX } from "../_chrome/own-articles";
import { CHAPTERS, Job, JOBS, SLOTS, type JobName } from "../_how/jobs";
import { CARD, WhatToExpect, YourPart } from "../_how/visuals";
import { FieldCta } from "../_landing/FieldCta";
import { SCAN_LOOK, SECTION_HEADING } from "../_landing/sections";
import { Head } from "../_library/head";
import { START_ID } from "../_library/parts";
import { ScoreTeaser, Start } from "../_offer/asks";
import { PriceHeading, PricingCard, phased, slotsOf } from "../scan/[domain]/_modules/pricing";

export const metadata: Metadata = staticMetadata(PUBLIC_ROUTE_SEO.how);

/** Attribute values, never sentences: the copy sweep reads a bare JSX
 *  attribute string as product voice. */
const PAGE_TEST_ID = "how-it-works";
const DISCLOSURE_TEST_ID = "how-disclosure";
const CHECKOUT_TEST_ID = "how-checkout";
/** The price panel on this page. */
const OFFER = "#offer";
const START = startCheckout.bind(null, "how_it_works");

const INNER = "rise mx-auto w-full max-w-6xl px-4";
const LABEL = "text-xs font-semibold uppercase tracking-wide text-primary";
const BODY = "text-base-content/70";

const bandClass = (band: boolean | undefined, pad = "py-12 lg:py-20"): string =>
  `border-base-300 border-t ${pad} ${band === true ? "bg-base-100" : ""}`;

function Section(p: {
  id: string;
  title: React.ReactNode;
  body?: string;
  /** What it shows under the text, full width, rather than beside it. */
  wide?: boolean;
  band?: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  const heading = `${p.id}-h`;
  return (
    <section id={p.id} aria-labelledby={heading} className={bandClass(p.band)}>
      <div className={`${INNER} grid grid-cols-1 items-start gap-8 ${p.wide === true ? "" : "lg:grid-cols-[5fr_7fr] lg:gap-12"}`}>
        <div className="flex min-w-0 flex-col gap-4">
          <h2 id={heading}>{p.title}</h2>
          {p.body === undefined ? null : <p className={`${BODY} max-w-2xl`}>{p.body}</p>}
        </div>
        <div className="flex min-w-0 flex-col items-stretch gap-4">{p.children}</div>
      </div>
    </section>
  );
}

const ScanCta = (): React.JSX.Element => <FieldCta section={START_ID} label={copy("flow.site.button")} className={`${SCAN_LOOK} btn-lg`} />;

/** The four steps, each card a link to its first job. */
const Steps = (): React.JSX.Element => (
  <ol className="grid grid-cols-1 gap-3">
    {CHAPTERS.map(({ n, jobs }) => (
      <li key={n} className="min-w-0">
        <a href={`#${JOBS[jobs[0]].id}`} className={`${CARD} ${CARD_LIFT} flex-row items-center gap-4 p-5`}>
          <span className="text-primary text-5xl font-extrabold tracking-tight">{n}</span>
          <span className="min-w-0 text-lg font-bold">{copy(`chapter.${n}.name`)}</span>
        </a>
      </li>
    ))}
  </ol>
);

function Top(): React.JSX.Element {
  return (
    <section id="top" aria-labelledby="top-h" className="pt-12 pb-12 lg:pt-16">
      <div className={INNER}>
        <Head
          id="top-h"
          top={<p className={LABEL}>{copy("how.eyebrow")}</p>}
          title={copy("how.headline")}
          mark={copy("how.headline.mark")}
          lead={
            <>
              <p className={`${BODY} max-w-2xl text-lg`}>{copy("how.lead")}</p>
              <div className="flex flex-wrap items-start gap-2">
                <div className="flex flex-col gap-2">
                  <Start action={START} />
                  <p className="text-sm font-semibold">{phased((arm) => `${slotsOf(arm).price} ${copy("price.interval")}`)}</p>
                </div>
                <ScanCta />
              </div>
              <p className={`${BODY} font-mono text-xs`}>{copy("flow.site.under")}</p>
            </>
          }
          aside={<Steps />}
        />
      </div>
    </section>
  );
}

/** One job's band: its chapter's head where it opens one, then the job with any `note` under it. */
function job(name: JobName, p: { band?: boolean; note?: React.ReactNode } = {}): React.JSX.Element {
  const { id } = JOBS[name];
  const heading = `${id}-h`;
  const chapter = CHAPTERS.find(({ jobs }) => jobs[0] === name);
  return (
    <section id={id} aria-labelledby={heading} className={bandClass(p.band)}>
      <div className={`${INNER} flex flex-col gap-10`}>
        {chapter === undefined ? null : (
          <div className="flex flex-col gap-3">
            <p className={LABEL}>{copy("chapter.eyebrow", { n: chapter.n })}</p>
            <h2 className={SECTION_HEADING}>{copy(`chapter.${chapter.n}.name`)}</h2>
            {chapter.line === null ? null : <p className={`${BODY} text-lg`}>{copy(chapter.line)}</p>}
          </div>
        )}
        <Job name={name} headingId={heading}>
          {p.note}
        </Job>
      </div>
    </section>
  );
}

/** The questions about the work, in the order a buyer asks them; money, refund and plan are Pricing's. */
const QUESTIONS = ["any", "start", "where", "choose", "facts", "control", "results", "languages", "mentions", "stop"] as const;
const ANSWER_SLOTS = { ...SLOTS, ...measuredCountryLists() };

export default function HowItWorksPage(): React.JSX.Element {
  return (
    <Surface
      arms={{
        compact: {
          kind: "declared",
          note: "full-width bands: the head and its four steps, then one band per job and section, the score ask and the price card, each one column of text then its picture",
        },
        medium: { kind: "same-as-below" },
        wide: { kind: "same-as-below" },
      }}
    >
      <main className="flex flex-col" data-testid={PAGE_TEST_ID}>
        <Top />

        {job("know", { band: true })}
        {job("competitors")}
        {job("searches", { band: true })}
        {job("ai")}

        <div className={bandClass(true, "py-12 lg:py-16")}>
          <div className={INNER}>
            <ScoreTeaser offer={OFFER} />
          </div>
        </div>

        {job("plan")}
        {job("true", {
          band: true,
          note: (
            <p className="flex items-start gap-2.5" data-testid={DISCLOSURE_TEST_ID}>
              <Sparkles size={18} strokeWidth={1.75} aria-hidden className="text-primary mt-1 shrink-0" />
              {copy("how.disclosure")}
            </p>
          ),
        })}
        {job("live")}
        {job("current", { band: true })}

        <Section id="found" title={copy("how.found.title")} body={copy("how.found.body")}>
          <WhatToExpect />
        </Section>
        <Section id="you-do" band title={copy("how.part.title")}>
          <YourPart />
        </Section>

        {/* Links to the old price section still land here; `#offer` is the price panel inside the card. */}
        <section id="value" aria-labelledby="value-h" className={bandClass(false)}>
          <div className={`${INNER} flex flex-col gap-8`} data-testid={CHECKOUT_TEST_ID}>
            <h2 id="value-h" className={SECTION_HEADING}>
              <PriceHeading />
            </h2>
            <PricingCard startAction={START} firstStep={`#${START_ID}`} firstPage={false} />
          </div>
        </section>

        <Section id="faq" band title={copy("landing.faq.heading")} wide>
          <div className="grid min-w-0 grid-cols-1 items-start gap-2 lg:grid-cols-2">
            {QUESTIONS.map((id) => (
              <details key={id} className="collapse collapse-arrow card-border bg-base-100 min-w-0 lg:odd:last:col-span-2">
                <summary className="collapse-title font-semibold">{copy(`landing.faq.${id}.q`)}</summary>
                <div className="collapse-content flex flex-col gap-2 text-sm text-base-content/70">
                  {/* An answer's line breaks are its paragraphs. */}
                  {copy(`landing.faq.${id}.a`, ANSWER_SLOTS)
                    .split("\n")
                    .map((line) => (
                      <p key={line}>{line}</p>
                    ))}
                  {id === "any" ? (
                    <a href="/website-setup" className="link link-primary inline-flex min-h-6 items-center self-start">
                      {copy("landing.hero.website")}
                    </a>
                  ) : null}
                </div>
              </details>
            ))}
          </div>
          {/* Proof sits after the questions, so nothing above leads away from Start. */}
          <a href={INDEX} className="link link-primary inline-flex min-h-6 items-center self-start">
            {copy("offer.before.own")}
          </a>
        </Section>

      </main>
    </Surface>
  );
}
