// The landing (docs/DESIGN.md *Landing order*, board PubLanding): the hero's scan and Start, one week of the work,
// the score, the four chapters, the guarantee, the road, the three bills, the to-do list and the offer card it ends on. Every Start goes to the card's `#offer`, which opens the checkout.
//
// A Server Component, served static (owner R-B, 2026-11-07): it reads no session, no cookie and no query. A refusal's
// `?problem=&value=` is read in the browser; `/scan/refused` serves the same page per request without JavaScript.
import type React from "react";
import { Suspense } from "react";
import type { Metadata } from "next";
import { Check, Sparkles } from "lucide-react";
import { Surface } from "@/ui/layout";
import { copy } from "@/lib/presentation/copy";
import { ScanForm, ScanFormFromQuery, type LandingSearchParams } from "./_landing/ScanForm";
import { scanFormWords } from "./_landing/scan-form-words";
import { HeroDemo } from "./_landing/HeroDemo";
import { demoOrigins } from "@/app/_root/csp";
import { HeroProof, ProofBand } from "./_landing/HeroProof";
import { HeroTitle } from "./_landing/HeroTitle";
import { WALKTHROUGH_SRC, Walkthrough } from "./_landing/Walkthrough";
import { Receipts } from "./_landing/Receipts";
import { WorkLog } from "./_landing/WorkLog";
import { FIELD_SECTION_ID, HOW_SECTION_ID, PRICE_SECTION_ID, SECTION_HEADING } from "./_landing/sections";
import { CHAPTERS, JOBS, Points, See, shortLines, type JobName } from "./_how/jobs";
import { Road } from "./_how/visuals";
import { PUBLIC_ROUTE_SEO } from "./_seo/routes";
import { staticMetadata } from "./_seo/metadata";
import { JsonLd, homeSchemas } from "./_seo/structured";
import { marked } from "./_library/head";
import { START_ID } from "./_library/parts";
import { GuaranteeCard, ScoreTeaser, ShortGuarantee, Start } from "./_offer/asks";
import { startCheckout } from "./pricing/actions";
import { PriceHeading, PricingCard } from "./scan/[domain]/_modules/pricing";

/** The two lines under the field, one tick each. */
const offer = (): readonly string[] => [copy("landing.hero.offer.free"), copy("landing.hero.offer.quick")];

/** Bound to names: the copy sweep reads a bare JSX attribute string as voice. */
const PAGE_NAME = "landing";
const WORK_ID = "work";
const WORK_HEADING_ID = "work-h";
/** Every Start here goes to the price panel on this page. */
const OFFER = "#offer";

const SECTION = "border-t border-base-300 py-16 lg:py-24";
const INNER = "rise mx-auto w-full max-w-6xl px-4";
const BODY = "text-base-content/70";

/** The customer's whole part: what is asked, and how many. */
const TODO = [
  ["landing.todo.1", 1],
  ["landing.todo.2", 0],
  ["landing.todo.3", 0],
] as const;

/** One chapter: its jobs in short beside its pictures. */
function Chapter(p: (typeof CHAPTERS)[number]): React.JSX.Element {
  const jobs: readonly JobName[] = p.jobs;
  const pictures: readonly JobName[] = p.pictures;
  const heading = `chapter-${p.n}`;
  return (
    <section id={p.n === 1 ? HOW_SECTION_ID : undefined} aria-labelledby={heading} className={`${SECTION} ${p.n % 2 === 0 ? "bg-base-100" : ""}`}>
      <div className={`${INNER} grid grid-cols-1 items-center gap-12 lg:grid-cols-2`}>
        <div className={`flex min-w-0 flex-col items-start gap-5 ${p.n % 2 === 0 ? "lg:order-2" : ""}`}>
          <span className="text-primary text-6xl font-extrabold tracking-tight" aria-hidden>
            {p.n}
          </span>
          <h2 id={heading} className={SECTION_HEADING}>
            {copy(`chapter.${p.n}.name`)}
          </h2>
          {p.line === null ? null : <p className={`${BODY} text-xl`}>{copy(p.line)}</p>}
          {jobs.map((name) => (
            <div key={name} className="flex min-w-0 flex-col items-start gap-2">
              <h3 className={`${BODY} font-semibold italic`}>{copy(`job.${name}.q`)}</h3>
              <Points lines={shortLines(name)} className="text-lg" />
              <See name={name} />
            </div>
          ))}
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          {pictures.map((name) => {
            const { Picture } = JOBS[name];
            return <Picture key={name} />;
          })}
        </div>
      </div>
    </section>
  );
}

/** The one public route a stranger is meant to arrive at from a search
 *  result: indexable, in the sitemap, with its own share image. */
export const metadata: Metadata = staticMetadata(PUBLIC_ROUTE_SEO.landing);

/** Bound to a name: the copy sweep reads a bare JSX string as voice. */
const BLOCKS_PAINT = "render";
const DEMO = demoOrigins();

export default function LandingPage(props: {
  searchParams?: Promise<LandingSearchParams> | LandingSearchParams;
}): React.JSX.Element {
  // A plain object is a refusal a per-request page hands in; Next's own promise is never read.
  const prefill = props.searchParams instanceof Promise ? undefined : props.searchParams;
  const words = scanFormWords();
  return (
    <Surface
      arms={{
        compact: {
          kind: "declared",
          note: "full-width bands: the hero, the week of work, the score, the four chapters, the guarantee, the road, the receipts, the to-do list and the offer card; each capped at max-w-6xl",
        },
        medium: { kind: "same-as-below" },
        wide: { kind: "same-as-below" },
      }}
    >
      {/* `data-page` lets the shared header hide the announcement bar on this page only. */}
      <main className="flex flex-col" data-page={PAGE_NAME}>
        <JsonLd blocks={homeSchemas()} />
        {/* ══ HERO ══ */}
        {/* First paint waits until the section after the hero is parsed: painted half-parsed, the centred columns jump as the demo's box fills in. */}
        <link rel="expect" href={`#${WORK_ID}`} blocking={BLOCKS_PAINT} />
        <section id={FIELD_SECTION_ID} className="pt-6 pb-12 lg:pt-10 lg:pb-22">
          {/* Wider than the other bands, so the 1024-wide demo is never drawn below a 0.70 scale. */}
          <div className="mx-auto grid w-full max-w-7xl grid-cols-1 items-center gap-8 px-4 lg:gap-12 xl:grid-cols-[minmax(0,3fr)_minmax(0,5fr)] 2xl:max-w-[90rem]">
            <div className="flex min-w-0 flex-col items-center gap-5 text-center lg:gap-6">
              <p className="badge badge-soft badge-primary badge-lg h-auto gap-1.5 py-1 font-semibold">
                <Sparkles size={16} strokeWidth={1.75} aria-hidden />
                {copy("landing.hero.why")}
              </p>
              <HeroTitle title={marked(copy("landing.headline"), copy("landing.headline.mark"))} />
              <p className="text-lg text-base-content/70">{copy("landing.subline")}</p>
              <div className="w-full">
                {prefill === undefined ? (
                  <Suspense fallback={<ScanForm hero words={words} />}>
                    <ScanFormFromQuery hero words={words} />
                  </Suspense>
                ) : (
                  <ScanForm hero initial={prefill} words={words} />
                )}
              </div>
              {/* Centred as a block, left-aligned inside, each check on its line's first row when it wraps. */}
              <ul className="flex flex-col gap-1.5 text-left">
                {offer().map((line) => (
                  <li key={line} className="text-base-content flex items-start gap-2 text-base font-semibold">
                    <Check size={20} strokeWidth={1.75} className="text-success mt-0.5 shrink-0" aria-hidden />
                    {line}
                  </li>
                ))}
              </ul>
              <p className="divider text-base-content/70 my-0 w-full text-sm">{copy("landing.hero.or")}</p>
              <div className="flex w-full flex-col items-center gap-2">
                <Start offer={OFFER} className="btn-primary btn-block min-h-11" />
                <ShortGuarantee />
              </div>
              <Suspense fallback={null}>
                <HeroProof />
              </Suspense>
            </div>
            {/* Plain `<a>`s: `next/link` would prefetch the demo from `/`. Capped while stacked, so the demo is never drawn above real size. */}
            <div className="mx-auto flex w-full max-w-4xl min-w-0 flex-col items-center gap-3 xl:max-w-none">
              {DEMO !== null && <HeroDemo origin={DEMO.demo} title={copy("landing.demo.frame.title")} />}
              <a href="/demo" className="link link-primary text-sm font-semibold max-md:hidden">
                {copy("landing.demo.open")}
              </a>
              <a href="/demo" className="btn btn-soft btn-primary btn-block min-h-11 md:hidden">
                {copy("landing.demo.open.phone")}
              </a>
            </div>
          </div>
        </section>

        <Suspense fallback={null}>
          <ProofBand />
        </Suspense>

        <Walkthrough src={WALKTHROUGH_SRC} />

        <section id={WORK_ID} aria-labelledby={WORK_HEADING_ID} className={`${SECTION} bg-base-100`}>
          <div className={`${INNER} grid grid-cols-1 items-start gap-12 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]`}>
            <div className="flex min-w-0 flex-col items-start gap-5 lg:sticky lg:top-(--head-clear)">
              <h2 id={WORK_HEADING_ID} className={SECTION_HEADING}>
                {copy("landing.work.heading")}
              </h2>
              <Points lines={[copy("landing.work.point.1"), copy("landing.work.point.2"), copy("landing.work.point.3")]} className="text-lg" />
              <See />
            </div>
            <WorkLog />
          </div>
        </section>

        <div className="bg-base-100 pb-16 lg:pb-24">
          <div className={INNER}>
            <ScoreTeaser offer={OFFER} />
          </div>
        </div>

        {CHAPTERS.map((chapter) => (
          <Chapter key={chapter.n} {...chapter} />
        ))}

        <section className={SECTION}>
          <div className={INNER}>
            <GuaranteeCard />
          </div>
        </section>

        <section className={`${SECTION} bg-base-100`}>
          <div className={`${INNER} flex flex-col gap-10`}>
            <h2 className={`text-center ${SECTION_HEADING}`}>{copy("landing.road.heading")}</h2>
            <Road />
          </div>
        </section>

        <section className={SECTION}>
          <div className={`${INNER} flex flex-col gap-6`}>
            <div className="flex flex-col items-center gap-3 text-center">
              {/* The catch word's box is taller than its line; the padding holds it inside the heading. */}
              <h2 className={`${SECTION_HEADING} py-1.5`}>{marked(copy("landing.cost.heading"), copy("landing.cost.heading.mark"))}</h2>
              <p className={`${BODY} text-xl`}>{copy("landing.cost.lead")}</p>
            </div>
            <Receipts />
          </div>
        </section>

        <section className={`${SECTION} bg-base-100`}>
          <div className={`${INNER} flex flex-col gap-8`}>
            <h2 className={`text-center ${SECTION_HEADING}`}>{copy("landing.todo.heading")}</h2>
            <ul className="flex flex-wrap justify-center gap-4">
              {TODO.map(([task, count]) => (
                <li key={task} className="rounded-box border-base-300 bg-base-100 flex w-72 flex-col items-center gap-2 border p-8 text-center">
                  <span className="text-primary text-7xl font-extrabold tracking-tight">{count}</span>
                  <span className="text-xl font-bold">{copy(task)}</span>
                  <span className={BODY}>{copy(`${task}.line`)}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id={PRICE_SECTION_ID} className={SECTION}>
          <div className={`${INNER} flex flex-col gap-8`}>
            <h2 className={SECTION_HEADING}>
              <PriceHeading />
            </h2>
            <PricingCard startAction={startCheckout.bind(null, "landing")} scanFirst={`#${START_ID}`} firstPage={false} />
          </div>
        </section>
      </main>
    </Surface>
  );
}
