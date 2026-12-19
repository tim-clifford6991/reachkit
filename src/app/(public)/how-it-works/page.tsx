// How the product works, in public (board *How it works*, docs/DESIGN.md *How it works page*): the eight jobs in
// four chapters, each with its picture of one example business, Harbor Plumbing, and the asks between them.
//
// No figure is typed: every number is a slot filled from `_how/facts.ts`, and the example's own numbers come from
// `_how/specimen.ts`. It says once that pages are written with an AI model.
//
// A Server Component.
import type React from "react";
import type { Metadata } from "next";
import { Building2, Calendar, Check, FileText, MessageSquare, RefreshCw, Search, ShieldCheck, Sparkles, Users, type LucideIcon } from "lucide-react";
import { Surface } from "@/ui/layout";
import { CARD_LIFT } from "@/ui/lift";
import { offerSlots } from "@/lib/account/offer/launch";
import { now } from "@/lib/config/now";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { measuredCountryLists } from "@/lib/locale/locales";
import { PUBLIC_ROUTE_SEO } from "../_seo/routes";
import { staticMetadata } from "../_seo/metadata";
import { startCheckout } from "../pricing/actions";
import { HOW_FACTS as F, OWN_PAGES_URL } from "../_how/facts";
import { EXAMPLES } from "../_how/specimen";
import { AskedToAi, BeforeLive, CARD, FactFile, MondayLabels, PageWithSources, ReportGlance, Road, SearchList, WeekPlan, WhatToExpect, WhoGetsThem, YourPart } from "../_how/visuals";
import { FieldCta } from "../_landing/FieldCta";
import { SECTION_HEADING } from "../_landing/sections";
import { Head } from "../_library/head";
import { START_ID } from "../_library/parts";
import { GuaranteeCard, OfferStrip, PurpleBand, ScoreTeaser, Start, TwoDoors } from "../_offer/asks";
import { PriceHeading, PricingCard } from "../scan/[domain]/_modules/pricing";

export const metadata: Metadata = staticMetadata(PUBLIC_ROUTE_SEO.how);

/** Attribute values, never sentences: the copy sweep reads a bare JSX
 *  attribute string as product voice. */
const PAGE_TEST_ID = "how-it-works";
const DISCLOSURE_TEST_ID = "how-disclosure";
const CHECKOUT_TEST_ID = "how-checkout";
/** Every Start here goes to the price panel on this page. */
const OFFER = "#offer";
const SCORE_ID = "score";

const INNER = "mx-auto w-full max-w-6xl px-4";
const LABEL = "text-xs font-semibold uppercase tracking-wide text-primary";
const BODY = "text-base-content/70";
const SLOTS = { ...F, hours: F.windowHours };
const FIRST_WEEK = { week: 1 };

const bandClass = (band: boolean | undefined, pad = "py-12 lg:py-20"): string =>
  `border-base-300 scroll-mt-20 border-t ${pad} ${band === true ? "bg-base-100" : ""}`;

function Section(p: {
  id: string;
  eyebrow?: string;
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
          <div>
            {p.eyebrow === undefined ? null : <p className={LABEL}>{p.eyebrow}</p>}
            <h2 id={heading} className="mt-2">
              {p.title}
            </h2>
          </div>
          {p.body === undefined ? null : <p className={`${BODY} max-w-2xl`}>{p.body}</p>}
        </div>
        <div className="flex min-w-0 flex-col items-stretch gap-4">{p.children}</div>
      </div>
    </section>
  );
}

/** An ask between two sections. */
const Ask = (p: { band?: boolean; children: React.ReactNode }): React.JSX.Element => (
  <div className={bandClass(p.band, "py-12 lg:py-16")}>
    <div className={INNER}>{p.children}</div>
  </div>
);

const ScanCta = (): React.JSX.Element => <FieldCta section={START_ID} label={copy("landing.submit.label")} className="btn btn-lg btn-soft btn-primary" />;

/** The four chapters, each card a link to its first job. */
const CHAPTERS = [
  { n: 1, href: "#research" },
  { n: 2, href: "#competitors" },
  { n: 3, href: "#plan" },
  { n: 4, href: "#current" },
] as const;

function Chapters(): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <h2 className="text-lg">{copy("how.steps.jump")}</h2>
      <ol className="grid grid-cols-1 gap-3">
        {CHAPTERS.map(({ n, href }) => (
          <li key={n} className="min-w-0">
            <a href={href} className={`${CARD} ${CARD_LIFT} flex-row items-center gap-4 p-5`}>
              <span className="text-primary text-5xl font-extrabold tracking-tight">{n}</span>
              <span className="flex min-w-0 flex-col">
                <span className="text-lg font-bold">{copy(`chapter.${n}.name`)}</span>
                <span className={`${BODY} text-sm`}>{copy(`chapter.${n}.short`, SLOTS)}</span>
              </span>
            </a>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Top(): React.JSX.Element {
  return (
    <section id="top" aria-labelledby="top-h" className="scroll-mt-16 pt-12 pb-12 lg:pt-16">
      <div className={INNER}>
        <Head
          id="top-h"
          top={<p className={LABEL}>{copy("how.eyebrow")}</p>}
          title={copy("how.headline")}
          mark={copy("how.headline.mark")}
          lead={
            <>
              <p className={`${BODY} max-w-2xl text-lg`}>{copy("how.lead", { business: EXAMPLES.plumber.business })}</p>
              <div className="flex flex-wrap items-center gap-2">
                <Start offer={OFFER} />
                <ScanCta />
              </div>
              <p className={`${BODY} font-mono text-xs`}>{copy("landing.hero.assurance")}</p>
            </>
          }
          aside={<Chapters />}
        />
      </div>
    </section>
  );
}

const NUMBERS = [
  ["how.numbers.pages", F.pages],
  ["how.numbers.searches", F.searches],
  ["how.numbers.answers", F.answers],
  ["how.numbers.checks", F.checks],
  ["how.numbers.week", F.weekPages],
] as const satisfies readonly (readonly [CopyKey, number])[];

function Numbers(): React.JSX.Element {
  return (
    <div className={bandClass(false, "py-12")}>
      <ul className={`${INNER} grid grid-cols-2 gap-3 lg:grid-cols-5`}>
        {NUMBERS.map(([key, figure], i) => (
          <li key={key} className={`${CARD} items-center gap-1 p-5 text-center ${i === NUMBERS.length - 1 ? "col-span-2 lg:col-span-1" : ""}`}>
            <span className={`${BODY} text-sm`}>{copy("how.numbers.upto")}</span>
            <span className="text-primary text-5xl font-extrabold tracking-tight">{figure}</span>
            <span className={`${BODY} text-sm`}>{copy(key)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const Points = (p: { lines: readonly string[]; className?: string }): React.JSX.Element => (
  <ul className="flex flex-col gap-2.5">
    {p.lines.map((line) => (
      <li key={line} className={`flex items-start gap-2.5 ${p.className ?? ""}`}>
        <Check size={18} strokeWidth={1.75} aria-hidden className="text-success mt-1 shrink-0" />
        <span className="min-w-0">{line}</span>
      </li>
    ))}
  </ul>
);

interface JobShape {
  readonly id: string;
  readonly icon: LucideIcon;
  /** How many lines its detail holds. */
  readonly more: number;
  /** The chapter this job opens. */
  readonly chapter?: (typeof CHAPTERS)[number]["n"];
  readonly band?: true;
}

/** The eight jobs in page order, each with the anchor links reach it by. */
const JOBS = {
  know: { id: "research", icon: Building2, more: 4, chapter: 1, band: true },
  competitors: { id: "competitors", icon: Users, more: 2, chapter: 2 },
  searches: { id: "questions", icon: Search, more: 2, band: true },
  ai: { id: "ai", icon: MessageSquare, more: 2 },
  plan: { id: "plan", icon: Calendar, more: 3, chapter: 3, band: true },
  true: { id: "true", icon: ShieldCheck, more: 4 },
  live: { id: "pages", icon: FileText, more: 4, band: true },
  current: { id: "current", icon: RefreshCw, more: 3, chapter: 4 },
} as const satisfies Record<string, JobShape>;

/** One job: the buyer's question, what we do, the detail with any `note` under it, and its picture. */
function job(name: keyof typeof JOBS, picture: React.ReactNode, note?: React.ReactNode): React.JSX.Element {
  const p: JobShape = JOBS[name];
  const heading = `${p.id}-h`;
  const say = (part: string): string => copy(`job.${name}.${part}` as CopyKey, SLOTS);
  const lines = (prefix: string, count: number): string[] => Array.from({ length: count }, (_, i) => say(`${prefix}${i + 1}`));
  return (
    <section id={p.id} aria-labelledby={heading} className={bandClass(p.band)}>
      <div className={`${INNER} flex flex-col gap-10`}>
        {p.chapter === undefined ? null : (
          <div className="flex flex-col gap-3">
            <p className={LABEL}>{copy("chapter.eyebrow", { n: p.chapter, name: copy(`chapter.${p.chapter}.name`) })}</p>
            <h2 className={SECTION_HEADING}>{copy(`chapter.${p.chapter}.heading`)}</h2>
            <p className={`${BODY} text-lg`}>{copy(`chapter.${p.chapter}.line`)}</p>
          </div>
        )}
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col items-start gap-4">
            <p className="flex items-center gap-2.5">
              <span className="bg-primary text-primary-content grid size-10 shrink-0 place-items-center rounded-full">
                <p.icon size={20} strokeWidth={1.75} aria-hidden />
              </span>
              <span className={`${BODY} font-semibold italic`}>{say("q")}</span>
            </p>
            <h3 id={heading} className="text-2xl font-bold">
              {say("title")}
            </h3>
            <Points lines={lines("", 3)} className="text-lg" />
            <div className="rounded-box bg-base-200 flex w-full flex-col gap-3 p-4">
              <p className="text-sm font-semibold">{copy("job.detail")}</p>
              <Points lines={lines("more.", p.more)} />
              {note}
            </div>
          </div>
          <div className="min-w-0">{picture}</div>
        </div>
      </div>
    </section>
  );
}

type Question = { q: CopyKey; a: CopyKey; vars?: Record<string, string | number> };

/** The questions, in the landing's and pricing's words. */
const questions = (): readonly Question[] => [
  { q: "landing.faq.results.q", a: "landing.faq.results.a" },
  { q: "landing.faq.approve.q", a: "landing.faq.approve.a" },
  { q: "landing.faq.true.q", a: "landing.faq.true.short" },
  { q: "landing.faq.apps.q", a: "landing.faq.apps.a" },
  { q: "landing.faq.any.q", a: "landing.faq.any.a" },
  { q: "landing.faq.start.q", a: "landing.faq.start.a" },
  { q: "landing.faq.german.q", a: "landing.faq.german.short", vars: measuredCountryLists() },
  { q: "pricing.faq.sites.q", a: "pricing.faq.sites.a", vars: SLOTS },
  { q: "landing.faq.stop.q", a: "landing.faq.stop.a" },
  { q: "pricing.faq.refund.q", a: "pricing.faq.refund.a", vars: offerSlots(now()) },
];

export default function HowItWorksPage(): React.JSX.Element {
  return (
    <Surface
      arms={{
        compact: {
          kind: "declared",
          note: "full-width bands: the head and its four chapters, then one band per job, ask and section, each one column of text then its picture",
        },
        medium: { kind: "same-as-below" },
        wide: { kind: "same-as-below" },
      }}
    >
      <main className="flex flex-col" data-testid={PAGE_TEST_ID}>
        <Top />

        <Section id="report" band eyebrow={copy("how.report.eyebrow")} title={copy("how.report.heading")} body={copy("how.report.line")}>
          {ReportGlance(EXAMPLES.plumber)}
          <div>
            <ScanCta />
          </div>
        </Section>
        <Numbers />

        {job("know", <FactFile />)}

        {job("competitors", <WhoGetsThem />)}
        {job("searches", <SearchList />)}
        {job("ai", <AskedToAi />)}

        <Ask>
          <ScoreTeaser id={SCORE_ID} offer={OFFER} />
        </Ask>

        {job("plan", <WeekPlan />)}
        {job(
          "true",
          <PageWithSources />,
          <p className="flex items-start gap-2.5" data-testid={DISCLOSURE_TEST_ID}>
            <Sparkles size={18} strokeWidth={1.75} aria-hidden className="text-primary mt-1 shrink-0" />
            {copy("how.disclosure")}
          </p>
        )}
        {job("live", <BeforeLive />)}

        <Ask>
          <GuaranteeCard offer={OFFER} scanFirst={`#${START_ID}`} />
        </Ask>

        {job("current", <MondayLabels />)}
        <Section id="found" band title={copy("how.found.title", FIRST_WEEK)} body={copy("how.found.body")}>
          <WhatToExpect />
        </Section>

        <Ask>
          <OfferStrip offer={OFFER} />
        </Ask>

        <Section id="you-do" title={copy("how.part.title")} body={copy("how.part.body")}>
          <YourPart />
        </Section>

        <Ask band>
          <TwoDoors offer={OFFER} />
        </Ask>

        <section aria-labelledby="road-h" className={bandClass(true)}>
          <div className={`${INNER} flex flex-col gap-10`}>
            <h2 id="road-h" className={`text-center ${SECTION_HEADING}`}>
              {copy("landing.road.heading")}
            </h2>
            <Road />
          </div>
        </section>

        {/* Links to the old price section still land here; `#offer` is the price panel inside the card. */}
        <section id="value" aria-labelledby="value-h" className={bandClass(false)}>
          <div className={`${INNER} flex flex-col gap-8`} data-testid={CHECKOUT_TEST_ID}>
            <h2 id="value-h" className={SECTION_HEADING}>
              <PriceHeading />
            </h2>
            <PricingCard startAction={startCheckout.bind(null, "how_it_works")} scanFirst={`#${START_ID}`} firstPage={false} />
          </div>
        </section>

        <Section id="faq" title={copy("landing.faq.heading")} wide>
          <div className="grid min-w-0 grid-cols-1 items-start gap-2 lg:grid-cols-2">
            {questions().map((item) => (
              <details key={item.q} className="collapse collapse-arrow card-border bg-base-100 min-w-0">
                <summary className="collapse-title font-semibold">{copy(item.q)}</summary>
                <div className="collapse-content text-sm text-base-content/70">
                  <p>{copy(item.a, item.vars)}</p>
                </div>
              </details>
            ))}
          </div>
          {/* Proof sits after the questions, so nothing above leads away from Start. */}
          <a href={OWN_PAGES_URL} className="link link-primary inline-flex min-h-6 items-center self-start">
            {copy("offer.before.own")}
          </a>
        </Section>

        <div className={`${INNER} pb-16 lg:pb-24`}>
          <PurpleBand variant="close" offer={OFFER} />
        </div>
      </main>
    </Surface>
  );
}
