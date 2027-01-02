// SPEC §1 — what a business with no website reads before it starts: what it gets, the five steps and what they cost.
// It starts alone or writes to us; while starts are closed (`site-start/switch.ts`), writing is the one way in and every
// other line stands. Served static: the switch clears it, and the prices turn with the reader's clock.
import type React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { ArrowRight, Check, Circle, CircleCheck, Clock, FileText, Globe, Mail, MapPin, Minus, Phone, ShieldCheck, Tag, UserRound } from "lucide-react";
import { Surface } from "@/ui/layout";
import { FLOAT } from "@/ui/lift";
import { LIST_PRICE_EUR_CENTS, NAME_ENDINGS, PRICE_EUR_CENTS, SITE_PRICE_EUR_CENTS } from "@/lib/config/constants";
import { euros } from "@/lib/account/offer/launch";
import { copy, wordsOf, type CopyKey } from "@/lib/presentation/copy";
import { startsOpen } from "@/lib/site-start/switch";
import { HOW_FACTS } from "../_how/facts";
import { EXAMPLES } from "../_how/specimen";
import { CARD, ExampleTag, ICON } from "../_how/visuals";
import { SECTION_HEADING } from "../_landing/sections";
import { Head } from "../_library/head";
import { Tile } from "../_library/parts";
import { PUBLIC_ROUTE_SEO } from "../_seo/routes";
import { staticMetadata } from "../_seo/metadata";
import { phased, slotsOf } from "../scan/[domain]/_modules/pricing";
import { WriteTo } from "./WriteTo";

export const metadata: Metadata = staticMetadata(PUBLIC_ROUTE_SEO.websiteSetup);

export const dynamic = "force-static";
// The ceiling for a switch whose clear never landed.
export const revalidate = 3600;

/** Attribute values, never sentences (the copy sweep). */
const PAGE_TEST_ID = "website-setup";
const INNER = "rise mx-auto flex w-full min-w-0 max-w-6xl flex-col gap-8 px-4";
const SECTION = "border-base-300 border-t py-12 lg:py-20";
const SOFT = "text-base-content/70";
const PRICE_ROW = "flex min-w-0 items-baseline justify-between gap-4 py-3";
const ROWS = "divide-base-300 flex flex-col divide-y";

const E = EXAMPLES.plumber;
const NAME = E.names[0]!;
const ENDINGS = NAME_ENDINGS.map((ending) => `.${ending}`);
const WEEK = { weekPages: HOW_FACTS.weekPages };

const PROFILE = [["reach", Check], ["short", Check], ["work", Minus], ["page", Minus]] as const;
const SITE = ["reach", "offer", "answers", "pages"] as const;
const ASKED = [["offer", Tag], ["reach", Phone], ["hours", Clock], ["owner", UserRound]] as const;
const WRITTEN = [[E.page.title, "calendar.stage.live"], [E.live.working, "calendar.stage.live"], [E.plan[2]!.title, "overview.rivals.status.up-next"]] as const;
const QUESTIONS = ["alone", "when", "names", "owner", "refund", "stop", "have"] as const;
const ANSWER_SLOTS: Partial<Record<(typeof QUESTIONS)[number], Record<string, string | number>>> = {
  names: { endings: `${ENDINGS.slice(0, -1).join(", ")} or ${ENDINGS.at(-1)!}` },
  stop: { hostedDays: HOW_FACTS.hostedDays },
};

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

/** A text's line breaks are its paragraphs. */
const Lines = (p: { text: string; className?: string }): React.JSX.Element => (
  <>
    {p.text.split("\n").map((line) => (
      <p key={line} className={p.className}>{line}</p>
    ))}
  </>
);

/** The ways in. The address is written out too, for a browser that opens no mail program. */
function Begin(p: { open: boolean }): React.JSX.Element {
  const address = copy("chrome.footer.contact.address");
  return (
    <div className="flex min-w-0 flex-col items-start gap-3">
      <div className="flex min-w-0 flex-wrap gap-3">
        {p.open ? (
          // Its own document: that screen's scripts carry the request's nonce.
          <a href={PUBLIC_ROUTE_SEO.websiteStart.route} className="btn btn-primary btn-lg">
            {copy("site.name.title")}
            <ArrowRight size={20} strokeWidth={1.75} aria-hidden />
          </a>
        ) : null}
        <a href={`mailto:${address}?subject=${encodeURIComponent(copy("website.eyebrow"))}`} className={`btn btn-primary btn-lg ${p.open ? "btn-outline" : ""}`}>
          <Mail size={20} strokeWidth={1.75} aria-hidden />
          {copy("site.help.action")}
        </a>
      </div>
      <div className={`${SOFT} flex min-w-0 flex-col gap-1 text-sm`}>
        {p.open ? <p>{copy("website.start.line")}</p> : null}
        <p>
          <WriteTo line={p.open ? "{address}" : wordsOf(["site.help.line"])["site.help.line"]} address={address} />
        </p>
      </div>
    </div>
  );
}

/** The address as it will be theirs, over the endings we sell. */
function Address(): React.JSX.Element {
  const dot = NAME.name.indexOf(".");
  return (
    <figure className={`${CARD} ${FLOAT}`}>
      <div className="card-body gap-4 p-5 lg:p-6">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <ExampleTag />
          <span className="badge badge-soft badge-success gap-1.5 font-semibold">
            <Check size={14} strokeWidth={2} aria-hidden />
            {copy("website.address.yours")}
          </span>
        </div>
        <p className="flex min-w-0 items-center gap-3">
          <Globe size={24} strokeWidth={1.75} aria-hidden className="text-primary shrink-0" />
          <span className="min-w-0 font-mono text-xl leading-normal font-semibold wrap-anywhere sm:text-3xl lg:text-2xl xl:text-3xl" data-example>
            {NAME.name.slice(0, dot)}
            <span className="text-primary">{NAME.name.slice(dot)}</span>
          </span>
        </p>
        <ul className="flex flex-wrap gap-2">
          {ENDINGS.map((ending) => (
            <li key={ending} className="badge badge-outline border-base-300 font-mono">{ending}</li>
          ))}
        </ul>
      </div>
    </figure>
  );
}

/** What a buyer finds: `ours` carries the primary edge. */
function Find(p: { title: string; Icon: typeof Globe; ours?: true; rows: readonly (readonly [string, typeof Check])[] }): React.JSX.Element {
  return (
    <div className={`${CARD} ${p.ours ? "border-primary" : ""}`}>
      <div className="card-body gap-4">
        <h3 className="flex items-center gap-3 text-lg font-bold">
          <Tile Icon={p.Icon} tone={p.ours ? "solid" : "muted"} />
          {p.title}
        </h3>
        <ul className="flex flex-col gap-3">
          {p.rows.map(([row, Icon]) => (
            <li key={row} className={`flex min-w-0 items-start gap-2.5 ${Icon === Minus ? SOFT : ""}`}>
              <Icon size={18} strokeWidth={1.75} aria-hidden className={`mt-0.5 shrink-0 ${Icon === Minus ? "" : "text-success"}`} />
              {row}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** One step: who does it and what happens, beside its picture; every second one turns round on a wide screen. */
function Step(p: { n: number; who: "both" | "you" | "us"; title: CopyKey; line: CopyKey; points: readonly CopyKey[]; picture: React.ReactNode }): React.JSX.Element {
  return (
    <li className="grid min-w-0 grid-cols-1 items-center gap-6 lg:grid-cols-2 lg:gap-12">
      <div className={`flex min-w-0 flex-col items-start gap-4 ${p.n % 2 === 0 ? "lg:order-last" : ""}`}>
        <div className="flex items-center gap-3">
          <span className="text-primary text-5xl font-extrabold tracking-tight" aria-hidden>{p.n}</span>
          <span className={`badge font-semibold ${p.who === "us" ? "badge-ghost" : "badge-primary"}`}>{copy(`website.who.${p.who}`)}</span>
        </div>
        <h3 className="text-2xl font-bold tracking-tight">{copy(p.title)}</h3>
        <p className={`${SOFT} text-lg`}>{copy(p.line, p.line === "website.pages.line" ? WEEK : undefined)}</p>
        {p.points.length === 0 ? null : (
          <ul className="flex flex-col gap-2">
            {p.points.map((point) => (
              <li key={point} className="flex min-w-0 items-start gap-2.5">
                <Check size={18} strokeWidth={1.75} aria-hidden className="text-success mt-0.5 shrink-0" />
                {copy(point)}
              </li>
            ))}
          </ul>
        )}
      </div>
      {p.picture}
    </li>
  );
}

/** A step's picture: its name, then what it shows. */
function Picture(p: { title: string; example?: true; children: React.ReactNode }): React.JSX.Element {
  return (
    <figure className={`${CARD} ${FLOAT}`}>
      <div className="card-body gap-3 p-5 lg:p-6">
        <p className="flex items-center justify-between gap-2 font-bold">
          {p.title}
          {p.example ? <ExampleTag /> : null}
        </p>
        {p.children}
      </div>
    </figure>
  );
}

const Names = (): React.JSX.Element => (
  <Picture title={copy("website.name.example")} example>
    <ul className="flex flex-col gap-2" data-example>
      {E.names.map((each) => {
        const chosen = each === NAME, Icon = chosen ? CircleCheck : Circle;
        return (
          <li key={each.name} className={`rounded-field flex min-w-0 items-center gap-3 border px-4 py-3 ${chosen ? "border-primary bg-primary/5" : "border-base-300"}`}>
            <Icon {...ICON} className={`shrink-0 ${chosen ? "text-primary" : "text-base-content/40"}`} />
            <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
              <span className="min-w-0 font-mono text-sm font-semibold wrap-anywhere">{each.name}</span>
              <span className="text-sm">
                {each.first === each.later ? copy("site.name.price", { price: `€${each.first}` }) : copy("site.name.price.two", { first: `€${each.first}`, later: `€${each.later}` })}
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  </Picture>
);

/** The homepage as it stands at their name. */
function Homepage(): React.JSX.Element {
  const reach = [[Phone, E.home.phone], [MapPin, E.home.area], [Clock, E.home.hours]] as const;
  return (
    <figure className={`mockup-browser border-base-300 bg-base-100 w-full min-w-0 border ${FLOAT}`}>
      <div className="mockup-browser-toolbar">
        <div className="input h-auto w-full min-w-0 py-1">
          <span className="min-w-0 font-mono text-xs break-all whitespace-normal" data-example>{NAME.name}</span>
        </div>
      </div>
      <div className="border-base-300 flex flex-col gap-6 border-t p-5 lg:p-6">
        <div className="flex min-w-0 flex-col items-start gap-2">
          <ExampleTag />
          <p className="text-3xl font-extrabold tracking-tight" data-example>{E.business}</p>
          <p data-example>{E.read.sell.text}</p>
        </div>
        <ul className="rounded-field bg-base-200 flex min-w-0 flex-wrap gap-x-5 gap-y-2 p-4 text-sm" data-example>
          {reach.map(([Icon, text]) => (
            <li key={text} className="flex min-w-0 items-start gap-1.5">
              <Icon {...ICON} className="mt-0.5 shrink-0" />
              {text}
            </li>
          ))}
        </ul>
        <div className="grid min-w-0 grid-cols-1 gap-6 sm:grid-cols-2" data-example>
          {([["hosted.home.offer.service", E.home.offers], ["hosted.index.recent", [E.page.title, E.live.working]]] as const).map(([title, rows]) => (
            <div key={title} className="flex min-w-0 flex-col gap-1">
              <p className="font-bold">{copy(title)}</p>
              <ul className={ROWS}>
                {rows.map((row) => (
                  <li key={row} className="py-2">{row}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </figure>
  );
}

/** One line of a price card; monthly unless it is `once`. */
function Price(p: { name: string; line?: string; amount: string; total?: true; once?: true }): React.JSX.Element {
  return (
    <li className={PRICE_ROW}>
      <span className="flex min-w-0 flex-col">
        <span className={p.total ? "text-xl font-bold" : "font-semibold"}>{p.name}</span>
        {p.line === undefined ? null : <span className={`${SOFT} text-sm`}>{p.line}</span>}
      </span>
      <span className="flex shrink-0 flex-wrap items-baseline justify-end gap-x-1.5">
        <span className={p.total ? "text-3xl font-bold" : "text-xl font-bold"}>{p.amount}</span>
        {p.once ? null : <span className="text-sm">{copy("price.interval")}</span>}
      </span>
    </li>
  );
}

/** What the first payment holds, and what follows it. */
const Payment = (): React.JSX.Element => (
  <Picture title={copy("website.pay.example")} example>
    {phased((arm) => {
      const slots = slotsOf(arm), sale = arm.ends !== null, monthly = monthlyOf(sale);
      return (
        <ul className={ROWS}>
          <Price name={copy("website.cost.pages")} line={sale ? copy("website.pay.launch", slots) : copy("website.cost.pages.line", WEEK)} amount={slots.price} once />
          <Price name={copy("website.cost.site")} line={copy("website.cost.site.line")} amount={euros(SITE_PRICE_EUR_CENTS)} once />
          <Price name={NAME.name} line={copy("website.pay.name")} amount={`€${NAME.first}`} once />
          <Price name={copy("website.pay.today")} line={copy("website.pay.then", { monthly: euros(monthly) })} amount={euros(monthly + NAME.first * 100)} total once />
        </ul>
      );
    })}
  </Picture>
);

/** Both monthly lines together. */
const monthlyOf = (sale: boolean): number => (sale ? PRICE_EUR_CENTS : LIST_PRICE_EUR_CENTS) + SITE_PRICE_EUR_CENTS;

const Cost = (): React.JSX.Element => (
  <div className={CARD}>
    <div className="card-body gap-4 p-5 lg:p-8">
      {phased((arm) => {
        const slots = slotsOf(arm), sale = arm.ends !== null;
        return (
          <div className="flex flex-col gap-3">
            <ul className={ROWS}>
              <Price name={copy("website.cost.pages")} line={copy("website.cost.pages.line", WEEK)} amount={slots.price} />
              <Price name={copy("website.cost.site")} line={copy("website.cost.site.line")} amount={euros(SITE_PRICE_EUR_CENTS)} />
              <Price name={copy("website.cost.total")} amount={euros(monthlyOf(sale))} total />
            </ul>
            {sale ? <p className="text-sm">{copy("website.cost.launch", { endsOn: slots.endsOn, price: slots.price, after: euros(monthlyOf(false)) })}</p> : null}
            <div className="border-base-300 flex flex-col border-t pt-3">
              <p className="font-semibold">{copy("website.cost.name")}</p>
              <Lines text={copy("website.cost.name.line")} className={`${SOFT} text-sm`} />
            </div>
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

const Asked = (): React.JSX.Element => (
  <Picture title={copy("website.tell.asked")}>
    <ul className={ROWS}>
      {ASKED.map(([asked, Icon]) => (
        <li key={asked} className="flex items-center gap-3 py-3 font-semibold">
          <Tile Icon={Icon} />
          {copy(`website.tell.asked.${asked}`)}
        </li>
      ))}
    </ul>
  </Picture>
);

const Pages = (): React.JSX.Element => (
  <figure className={`${CARD} ${FLOAT}`}>
    <div className="card-body gap-3 p-5 lg:p-6">
      <ExampleTag />
      <ul className={ROWS}>
        {WRITTEN.map(([title, state]) => (
          <li key={title} className="flex min-w-0 items-center gap-3 py-3">
            <Tile Icon={FileText} />
            <span className="min-w-0 flex-1 font-semibold" data-example>{title}</span>
            <span className={`badge badge-soft badge-sm shrink-0 ${state === "calendar.stage.live" ? "badge-success" : ""}`}>{copy(state)}</span>
          </li>
        ))}
      </ul>
    </div>
  </figure>
);

/** The five steps in order. */
const STEPS = [
  { who: "both", title: "site.name.title", line: "website.name.line", points: ["website.name.pick", "website.name.years", "website.name.before", "website.name.unsure"], picture: <Names /> },
  { who: "you", title: "website.pay.title", line: "website.pay.line", points: ["website.pay.parts", "website.pay.card", "website.pay.account"], picture: <Payment /> },
  { who: "both", title: "setup.business.title", line: "website.tell.line", points: ["website.tell.register", "website.tell.lost"], picture: <Asked /> },
  { who: "us", title: "website.build.title", line: "website.build.line", points: ["website.build.facts"], picture: <Homepage /> },
  { who: "us", title: "website.pages.title", line: "website.pages.line", points: [], picture: <Pages /> },
] as const satisfies readonly Omit<Parameters<typeof Step>[0], "n">[];

/** An unread switch is closed in a build, which has no copy to keep; after it this throws, so the last one stands. */
async function openNow(): Promise<boolean> {
  try {
    return await startsOpen();
  } catch (error) {
    if (process.env.NEXT_PHASE !== PHASE_PRODUCTION_BUILD) throw error;
    return false;
  }
}

export default async function WebsiteSetupPage(): Promise<React.JSX.Element> {
  const open = await openNow();
  return (
    <Surface
      arms={{
        compact: { kind: "declared", note: "full-width bands: the head, what buyers find, the five steps, the cost, the questions and the close; each capped at max-w-6xl" },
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
                <Begin open={open} />
              </>
            }
            aside={<Address />}
          />
        </div>

        <Section id="find" band title={copy("website.find.title")}>
          <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2 lg:gap-6">
            <Find title={copy("website.find.profile")} Icon={MapPin} rows={PROFILE.map(([row, Icon]) => [copy(`website.find.profile.${row}`), Icon])} />
            <Find title={copy("website.find.site")} Icon={Globe} ours rows={SITE.map((row) => [copy(`website.find.site.${row}`, row === "pages" ? WEEK : undefined), Check])} />
          </div>
        </Section>

        <Section id="steps" title={copy("website.steps.title")}>
          <div className={`${SOFT} flex max-w-2xl flex-col gap-1 text-lg`}>
            <Lines text={copy("website.steps.line")} />
          </div>
          <ol className="flex min-w-0 flex-col gap-14 pt-4 lg:gap-20">
            {STEPS.map((step, i) => (
              <Step key={step.title} n={i + 1} {...step} />
            ))}
          </ol>
        </Section>

        <Section id="cost" band title={copy("website.cost.title")}>
          <div className="grid min-w-0 grid-cols-1 items-start gap-8 lg:grid-cols-2 lg:gap-12">
            <div className="flex min-w-0 flex-col gap-6">
              <p className={`${SOFT} text-lg`}>{copy("website.cost.line")}</p>
              <Begin open={open} />
            </div>
            <Cost />
          </div>
        </Section>

        <Section id="questions" title={copy("website.faq.title")}>
          <div className="grid min-w-0 grid-cols-1 items-start gap-2 lg:grid-cols-2">
            {QUESTIONS.map((id) => (
              <details key={id} className="collapse collapse-arrow card-border bg-base-100 min-w-0 lg:odd:last:col-span-2">
                <summary className="collapse-title font-semibold">{copy(`website.faq.${id}.q`)}</summary>
                <div className={`collapse-content ${SOFT} flex flex-col gap-2 text-sm`}>
                  <Lines text={copy(`website.faq.${id}.a`, ANSWER_SLOTS[id])} />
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

        <Section id="start" band title={copy("website.close.title")}>
          <Begin open={open} />
        </Section>
      </main>
    </Surface>
  );
}
