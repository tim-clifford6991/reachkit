// SPEC §1 — what a business with no website reads before a call: what we do, what it costs and how to write to us.
// It opens no checkout: its one button writes a mail. Served static; the pages' price turns with the reader's clock.
import type React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Clock, CreditCard, Hammer, Mail, MapPin, MessageSquare, Pencil, Phone, Scale, ShieldCheck, Store, UserRound, Utensils } from "lucide-react";
import { Surface } from "@/ui/layout";
import { FLOAT } from "@/ui/lift";
import { LIST_PRICE_EUR_CENTS, PRICE_EUR_CENTS, SITE_PRICE_EUR_CENTS } from "@/lib/config/constants";
import { euros } from "@/lib/account/offer/launch";
import { copy } from "@/lib/presentation/copy";
import { HOW_FACTS } from "../_how/facts";
import { EXAMPLES } from "../_how/specimen";
import { CARD, ExampleTag, ICON } from "../_how/visuals";
import { SECTION_HEADING } from "../_landing/sections";
import { Head } from "../_library/head";
import { Tile } from "../_library/parts";
import { PUBLIC_ROUTE_SEO } from "../_seo/routes";
import { staticMetadata } from "../_seo/metadata";
import { phased, slotsOf } from "../scan/[domain]/_modules/pricing";

export const metadata: Metadata = staticMetadata(PUBLIC_ROUTE_SEO.websiteSetup);

/** Attribute values, never sentences (the copy sweep). */
const PAGE_TEST_ID = "website-setup";
const INNER = "rise mx-auto flex w-full min-w-0 max-w-6xl flex-col gap-8 px-4";
const SECTION = "border-base-300 border-t py-12 lg:py-20";
const SOFT = "text-base-content/70";
const PRICE_ROW = "flex min-w-0 items-baseline justify-between gap-4 py-3";

const WHO = [["shop", Store], ["food", Utensils], ["trade", Hammer], ["firm", Scale]] as const;
const WHY = [["ask", MessageSquare], ["profile", MapPin], ["site", ShieldCheck]] as const;
const STEPS = ["ask", "name", "build", "pages"] as const;
const YOURS = [["card", CreditCard], ["facts", Pencil]] as const;
const QUESTIONS = ["owner", "names", "refund", "stop", "have"] as const;

function Section(p: { id: string; title: string; band?: boolean; children: React.ReactNode }): React.JSX.Element {
  const heading = `${p.id}-h`;
  return (
    <section id={p.id} aria-labelledby={heading} className={`${SECTION} ${p.band === true ? "bg-base-100" : ""}`}>
      <div className={INNER}>
        <h2 id={heading} className={SECTION_HEADING}>
          {p.title}
        </h2>
        {p.children}
      </div>
    </section>
  );
}

/** The page's one action; the address stands under it for a browser that opens no mail program. */
function Write(): React.JSX.Element {
  const address = copy("chrome.footer.contact.address");
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <a href={`mailto:${address}?subject=${encodeURIComponent(copy("website.eyebrow"))}`} className="btn btn-primary btn-lg">
        <Mail size={20} strokeWidth={1.75} aria-hidden />
        {copy("website.write")}
      </a>
      <p className={`${SOFT} text-sm`}>{address}</p>
    </div>
  );
}

/** One part of the drawn homepage. */
function Part(p: { title: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p className="text-lg font-bold">{p.title}</p>
      {p.children}
    </div>
  );
}

/** The unnamed plumber's homepage in the five parts every homepage has. */
function Homepage(): React.JSX.Element {
  const { business, site, place, read, home, page, live } = EXAMPLES.plumber;
  const reach = [[Phone, home.phone], [MapPin, home.area], [Clock, home.hours]] as const;
  return (
    <figure className={`mockup-browser border-base-300 bg-base-100 w-full min-w-0 border ${FLOAT}`}>
      <div className="mockup-browser-toolbar">
        <div className="input h-auto w-full min-w-0 py-1">
          <span className="min-w-0 font-mono text-xs break-all whitespace-normal" data-example>{site}</span>
        </div>
      </div>
      <div className="border-base-300 flex flex-col gap-8 border-t p-5 lg:p-8">
        <div className="grid min-w-0 grid-cols-1 items-start gap-6 md:grid-cols-[3fr_2fr]">
          <div className="flex min-w-0 flex-col items-start gap-2">
            <ExampleTag />
            <p className="text-3xl font-extrabold tracking-tight" data-example>{business}</p>
            <p data-example>{read.sell.text}</p>
            <p className={`${SOFT} flex items-center gap-1.5`} data-example>
              <MapPin {...ICON} />
              {place}
            </p>
          </div>
          <div className="card card-border min-w-0" data-example>
            <div className="card-body gap-3 p-5">
              <Part title={copy("hosted.home.reach")}>
                {reach.map(([Icon, text]) => (
                  <p key={text} className="flex min-w-0 items-start gap-2">
                    <Icon {...ICON} className="mt-1 shrink-0" />
                    {text}
                  </p>
                ))}
              </Part>
            </div>
          </div>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-8 md:grid-cols-3" data-example>
          <Part title={copy("hosted.home.offer.service")}>
            <ul className="divide-base-300 flex flex-col divide-y">
              {home.offers.map((offer) => (
                <li key={offer} className="py-2">{offer}</li>
              ))}
            </ul>
          </Part>
          <Part title={copy("hosted.home.asks")}>
            <p className="font-semibold">{home.ask}</p>
            <p>{read.work.text}</p>
          </Part>
          <Part title={copy("hosted.index.recent")}>
            <p>{page.title}</p>
            <p>{live.working}</p>
          </Part>
        </div>
      </div>
    </figure>
  );
}

/** One monthly line of the price card. */
function Price(p: { name: string; line?: string; amount: string; total?: true }): React.JSX.Element {
  return (
    <li className={PRICE_ROW}>
      <span className="flex min-w-0 flex-col">
        <span className={p.total ? "text-xl font-bold" : "font-semibold"}>{p.name}</span>
        {p.line === undefined ? null : <span className={`${SOFT} text-sm`}>{p.line}</span>}
      </span>
      <span className="flex shrink-0 flex-wrap items-baseline justify-end gap-x-1.5">
        <span className={p.total ? "text-3xl font-bold" : "text-xl font-bold"}>{p.amount}</span>
        <span className="text-sm">{copy("price.interval")}</span>
      </span>
    </li>
  );
}

function Cost(): React.JSX.Element {
  return (
    <div className={`${CARD} w-full max-w-3xl`}>
      <div className="card-body gap-4 p-5 lg:p-8">
        {phased((arm) => {
          const slots = slotsOf(arm), sale = arm.ends !== null;
          return (
            <div className="flex flex-col gap-3">
              <ul className="divide-base-300 flex flex-col divide-y">
                <Price name={copy("website.cost.pages")} line={copy("website.cost.pages.line", { weekPages: HOW_FACTS.weekPages })} amount={slots.price} />
                <Price name={copy("website.cost.site")} line={copy("website.cost.site.line")} amount={euros(SITE_PRICE_EUR_CENTS)} />
                <Price name={copy("website.cost.total")} amount={euros((sale ? PRICE_EUR_CENTS : LIST_PRICE_EUR_CENTS) + SITE_PRICE_EUR_CENTS)} total />
              </ul>
              {sale ? <p className="text-sm">{copy("website.cost.launch", { endsOn: slots.endsOn, price: slots.price, after: euros(LIST_PRICE_EUR_CENTS + SITE_PRICE_EUR_CENTS) })}</p> : null}
              <p className="border-base-300 flex flex-col border-t pt-3">
                <span className="font-semibold">{copy("website.cost.name")}</span>
                <span className={`${SOFT} text-sm`}>{copy("website.cost.name.line")}</span>
              </p>
              <p className="flex items-start gap-2 text-sm">
                <ShieldCheck size={18} strokeWidth={1.75} aria-hidden className="text-success mt-0.5 shrink-0" />
                <span>
                  <span className="block font-semibold">{copy("offer.guarantee.title", slots)}</span>
                  {copy("website.cost.guarantee")}
                </span>
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function WebsiteSetupPage(): React.JSX.Element {
  return (
    <Surface
      arms={{
        compact: { kind: "declared", note: "full-width bands: the head, why, the steps, the example, their part, the cost, the questions and the close; each capped at max-w-6xl" },
        medium: { kind: "same-as-below" },
        wide: { kind: "same-as-below" },
      }}
    >
      <main className="flex flex-col" data-testid={PAGE_TEST_ID}>
        <div className={`${INNER} py-12 lg:pt-16`}>
          <Head
            id="top-h"
            top={<p className="eyebrow">{copy("website.eyebrow")}</p>}
            title={copy("website.title")}
            mark={copy("website.title.mark")}
            lead={
              <>
                <p className={`${SOFT} text-lg`}>{copy("website.lead")}</p>
                <Write />
              </>
            }
            aside={
              <section aria-labelledby="who-h" className={CARD}>
                <div className="card-body gap-4">
                  <h2 id="who-h" className="flex items-center gap-3 text-lg">
                    <Tile Icon={UserRound} tone="solid" />
                    {copy("website.who.title")}
                  </h2>
                  <ul className="flex flex-col gap-3">
                    {WHO.map(([who, Icon]) => (
                      <li key={who} className="flex items-center gap-3">
                        <Tile Icon={Icon} />
                        {copy(`website.who.${who}`)}
                      </li>
                    ))}
                  </ul>
                  <p className="font-semibold">{copy("website.who.line")}</p>
                </div>
              </section>
            }
          />
        </div>

        <Section id="why" band title={copy("website.why.title")}>
          <ul className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-3">
            {WHY.map(([why, Icon]) => (
              <li key={why} className={CARD}>
                <div className="card-body gap-3">
                  <Tile Icon={Icon} />
                  <p>{copy(`website.why.${why}`)}</p>
                </div>
              </li>
            ))}
          </ul>
        </Section>

        <Section id="call" title={copy("website.call.title")}>
          <ol className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
            {STEPS.map((step, i) => (
              <li key={step} className={`${CARD} flex-row items-start gap-4 p-5`}>
                <span className="text-primary text-5xl font-extrabold tracking-tight" aria-hidden>{i + 1}</span>
                <div className="flex min-w-0 flex-col gap-1">
                  <h3 className="text-lg font-bold">{copy(`website.call.${step}`)}</h3>
                  <p className={SOFT}>{copy(`website.call.${step}.line`, step === "pages" ? { weekPages: HOW_FACTS.weekPages } : undefined)}</p>
                </div>
              </li>
            ))}
          </ol>
        </Section>

        <Section id="example" band title={copy("website.example.title")}>
          <Homepage />
        </Section>

        <Section id="your-part" title={copy("website.yours.title")}>
          <ul className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
            {YOURS.map(([part, Icon]) => (
              <li key={part} className={CARD}>
                <div className="card-body gap-3">
                  <Tile Icon={Icon} />
                  <h3 className="text-lg font-bold">{copy(`website.yours.${part}`)}</h3>
                  <p className={SOFT}>{copy(`website.yours.${part}.line`)}</p>
                </div>
              </li>
            ))}
          </ul>
        </Section>

        <Section id="cost" band title={copy("website.cost.title")}>
          <Cost />
        </Section>

        <Section id="questions" title={copy("website.faq.title")}>
          <div className="grid min-w-0 grid-cols-1 items-start gap-2 lg:grid-cols-2">
            {QUESTIONS.map((id) => (
              <details key={id} className="collapse collapse-arrow card-border bg-base-100 min-w-0 lg:odd:last:col-span-2">
                <summary className="collapse-title font-semibold">{copy(`website.faq.${id}.q`)}</summary>
                <div className={`collapse-content ${SOFT} flex flex-col gap-2 text-sm`}>
                  {/* An answer's line breaks are its paragraphs. */}
                  {copy(`website.faq.${id}.a`, id === "stop" ? { hostedDays: HOW_FACTS.hostedDays } : undefined)
                    .split("\n")
                    .map((line) => (
                      <p key={line}>{line}</p>
                    ))}
                  {id === "have" ? (
                    <Link href="/pricing" className="link link-primary inline-flex min-h-6 items-center self-start">
                      {copy("website.faq.have.link")}
                    </Link>
                  ) : null}
                </div>
              </details>
            ))}
          </div>
        </Section>

        <Section id="write" band title={copy("website.close.title")}>
          <p className={`${SOFT} text-lg`}>{copy("website.close.line")}</p>
          <Write />
        </Section>
      </main>
    </Surface>
  );
}
