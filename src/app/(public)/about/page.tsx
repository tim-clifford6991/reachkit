// SPEC §1 How it works and About — who builds ReachKit, and why.
// src/app/(public)/about/page.tsx
//
// Board `PubAbout`: the lead and who builds it, why it exists with the
// before and now pictures, the rules, a real site and one score ask. The founder's name and place, the newest page of
// ReachKit's own blog and the public example report are read from stored
// rows (`_how/examples.ts`); where none is stored, that line is not drawn
// and the imprint still names the operator.
import type React from "react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Ban, ChevronRight, CircleCheck, CircleX, FileText, Info, Link as LinkIcon, Mail, Search, ShieldCheck, Sparkles, User, type LucideIcon } from "lucide-react";
import { Surface } from "@/ui/layout";
import { SiteMark } from "@/ui/SiteMark";
import { BrandMark } from "@/app/_brand/Brand";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { PUBLIC_ROUTE_SEO } from "../_seo/routes";
import { staticMetadata } from "../_seo/metadata";
import { readLiveExamples } from "../_how/examples";
import { ExampleTag } from "../_how/visuals";
import { SECTION_HEADING } from "../_landing/sections";
import { Head } from "../_library/head";
import { ScoreTeaser } from "../_offer/asks";

export const metadata: Metadata = staticMetadata(PUBLIC_ROUTE_SEO.about);

/** Attribute values, never sentences (the copy sweep). */
const CARD = "card bg-base-100 shadow-(--shadow-card) min-w-0";
const ROW_CARD = `${CARD} flex-row items-start gap-3 p-5`;
const BODY = "card-body gap-3";
const SECTION = "border-t border-base-300 py-16 lg:py-24";
const WHITE = `${SECTION} bg-base-100`;
const INNER = "rise mx-auto flex w-full min-w-0 max-w-6xl flex-col gap-10 px-4";
const EYEBROW = "text-primary text-xs font-semibold tracking-wide uppercase";
const SMALL = "text-base-content/70 text-sm";
const TILE = "rounded-field bg-primary/10 text-primary grid size-10 shrink-0 place-items-center";
const RULE_TILE = "rounded-field grid size-8 shrink-0 place-items-center";
const ICON = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;
const TILE_ICON = { size: 20, strokeWidth: 1.75, "aria-hidden": true } as const;
const NEW_TAB = { target: "_blank", rel: "noopener" } as const;
const PAGE_TEST_ID = "about";
const DISCLOSURE_TEST_ID = "about-disclosure";
const REPORT_TEST_ID = "about-report";
const FOUNDER_PHOTO = "/brand/Tim_ProfilePic.jpg";

/** The board's specimen, a fictional invoicing app's buyer; every domain is reserved. Drawn under `data-example`, so no reader takes it for a fact about ReachKit. */
const SPECIMEN = {
  search: "invoicing app for freelancers",
  results: [
    { name: "A big accounting suite", site: "a big suite’s site", path: "invoicing", title: "Invoicing for every size of business" },
    { name: "Competitor A", site: "competitor-a.example", path: "freelancers", title: "Send invoices and get paid faster" },
    { name: "Competitor B", site: "competitor-b.example", path: "invoices", title: "Simple invoices for freelancers" },
  ],
  question: "What’s a good invoicing app for freelancers?",
  answer: "Many freelancers use Competitor A or Competitor B.",
  /** The businesses the answer names, drawn bold where it names them. */
  named: ["Competitor A", "Competitor B"],
} as const;

/** The answer with each named business in bold. */
function Answer(): React.JSX.Element {
  const parts = SPECIMEN.answer.split(new RegExp(`(${SPECIMEN.named.join("|")})`));
  return <>{parts.map((part, i) => ((SPECIMEN.named as readonly string[]).includes(part) ? <strong key={i}>{part}</strong> : part))}</>;
}

const NEVER: readonly CopyKey[] = ["how.never.invent", "how.never.hide", "about.never.filler"];
const ALWAYS: readonly { key: CopyKey; Icon: LucideIcon }[] = [
  { key: "about.rules.source", Icon: LinkIcon },
  { key: "about.rules.checks", Icon: ShieldCheck },
  { key: "about.rules.unmeasured", Icon: Info },
];

export default async function AboutPage(): Promise<React.JSX.Element> {
  const { founder, page, report } = await readLiveExamples();
  const address = copy("chrome.footer.contact.address");

  return (
    <Surface
      arms={{
        compact: { kind: "declared", note: "full-width bands: the head, why, the rules, a real site and the score ask; each capped at max-w-6xl" },
        medium: { kind: "same-as-below" },
        wide: { kind: "same-as-below" },
      }}
    >
      <main className="flex flex-col" data-testid={PAGE_TEST_ID}>
        <div className={`${INNER} py-12 lg:pt-16`}>
          <Head
            id="top-h"
            title={copy("about.title")}
            mark={copy("about.title.mark")}
            lead={<p className="text-base-content/70 text-lg">{copy("about.lead")}</p>}
            aside={
              <section aria-labelledby="who-h" className={CARD}>
                <div className={BODY}>
                  <div className="flex min-w-0 items-center gap-3">
                    <span className={TILE}>
                      <User {...TILE_ICON} />
                    </span>
                    <h2 id="who-h" className="text-lg">
                      {copy("about.who.title")}
                    </h2>
                  </div>
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="avatar shrink-0">
                      <span className="size-12 rounded-full">
                        <Image src={FOUNDER_PHOTO} alt={copy("about.photo.alt")} width={48} height={48} className="object-cover" />
                      </span>
                    </span>
                    <p className="min-w-0">
                      {founder === null
                        ? null
                        : `${founder.place === null ? copy("about.who.founder", { name: founder.name }) : copy("about.who.founder.place", { name: founder.name, place: founder.place })} `}
                      <Link href="/imprint" className="link-hover">
                        {copy("about.who.imprint")}
                      </Link>
                    </p>
                  </div>
                  <a href={`mailto:${address}`} className="rounded-box bg-base-200 flex min-h-11 min-w-0 items-center gap-3 p-3">
                    <span className={TILE}>
                      <Mail {...TILE_ICON} />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="font-semibold">{copy("about.who.ask")}</span>
                      <span className={`${SMALL} break-all`}>{address}</span>
                    </span>
                    <ChevronRight {...TILE_ICON} className="text-primary shrink-0" />
                  </a>
                </div>
              </section>
            }
          />
        </div>

        <section id="why" aria-labelledby="why-h" className={WHITE}>
          <div className={INNER}>
            <div className="flex flex-col gap-3">
              <h2 id="why-h" className={SECTION_HEADING}>
                {copy("about.why.title")}
              </h2>
              <p className="text-base-content/70 text-lg">{copy("about.why.problem")}</p>
            </div>
            <div className="grid min-w-0 grid-cols-1 items-center gap-4 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
              <figure className={CARD}>
                <div className={BODY}>
                  <div className="flex items-start justify-between gap-2">
                    <p className={EYEBROW}>{copy("about.before.label")}</p>
                    <ExampleTag />
                  </div>
                  <p className="font-semibold">{copy("about.before.line")}</p>
                  <p className="rounded-box bg-base-200 flex items-center gap-2 px-3 py-2 text-sm">
                    <Search {...ICON} />
                    <span data-example>{SPECIMEN.search}</span>
                  </p>
                  <ol className="flex flex-col gap-3" aria-hidden data-example>
                    {SPECIMEN.results.map((r) => (
                      <li key={r.site} className="flex min-w-0 items-start gap-2">
                        <SiteMark domain={r.site} hasLogo={false} size={32} />
                        <span className="flex min-w-0 flex-col">
                          <span className="text-sm font-semibold">{r.name}</span>
                          <span className="font-mono text-base-content/70 text-xs break-all">{`${r.site} › ${r.path}`}</span>
                          <span className="text-primary text-sm">{r.title}</span>
                          <span aria-hidden="true" className="bg-base-300 mt-1.5 block h-2 w-3/4 rounded-full" />
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              </figure>
              <ArrowRight {...TILE_ICON} className="text-base-content/70 rotate-90 justify-self-center md:rotate-0" />
              <figure className={CARD}>
                <div className={BODY}>
                  <div className="flex items-start justify-between gap-2">
                    <p className={EYEBROW}>{copy("about.now.label")}</p>
                    <ExampleTag />
                  </div>
                  <p className="font-semibold">{copy("about.now.line")}</p>
                  <p className="rounded-box bg-base-200 self-end px-3 py-2 text-sm" data-example>{SPECIMEN.question}</p>
                  <div className="rounded-box border-base-300 flex flex-col gap-1 border p-3">
                    <span className={`${SMALL} flex items-center gap-1`}>
                      <Sparkles {...ICON} />
                      {copy("how.rivals.answer")}
                    </span>
                    <span className="text-sm" data-example>
                      <Answer />
                    </span>
                  </div>
                  <p className="rounded-box bg-error/10 text-error flex items-center gap-2 px-3 py-2 text-sm font-semibold">
                    <CircleX {...ICON} />
                    {copy("about.now.absent")}
                  </p>
                </div>
              </figure>
            </div>
          </div>
        </section>

        <section id="rules" aria-labelledby="rules-h" className={SECTION}>
          <div className={INNER}>
            <h2 id="rules-h" className={SECTION_HEADING}>
              {copy("about.rules.title")}
            </h2>
            <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-2">
                <h3 className="text-error flex items-center gap-2">
                  <Ban {...ICON} />
                  {copy("about.rules.never")}
                </h3>
                <ul className="flex flex-col gap-2">
                  {NEVER.map((key) => (
                    <li key={key} className={`${CARD} flex-row items-center gap-3 p-3`}>
                      <span className={`${RULE_TILE} bg-error/10 text-error`}>
                        <Ban {...ICON} />
                      </span>
                      <span className="text-base-content min-w-0 font-semibold">{copy(key)}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex min-w-0 flex-col gap-2">
                <h3 className="text-success flex items-center gap-2">
                  <CircleCheck {...ICON} />
                  {copy("about.rules.always")}
                </h3>
                <ul className="flex flex-col gap-2">
                  {ALWAYS.map(({ key, Icon }) => (
                    <li key={key} className="rounded-box bg-success/10 flex min-w-0 items-center gap-3 p-3">
                      <span className={`${RULE_TILE} bg-base-100 text-success`}>
                        <Icon {...ICON} />
                      </span>
                      <span className="text-base-content min-w-0 font-semibold">{copy(key)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <p className="flex items-start gap-2 text-sm" data-testid={DISCLOSURE_TEST_ID}>
              <Sparkles {...ICON} className="text-primary mt-0.5 shrink-0" />
              {copy("how.disclosure")}
            </p>
          </div>
        </section>

        {page === null && report === null ? null : (
          <section id="proof" aria-labelledby="proof-h" className={WHITE}>
            <div className={INNER}>
              <h2 id="proof-h" className={SECTION_HEADING}>
                {copy("about.proof.title")}
              </h2>
              <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                {page === null ? null : (
                  <a href={page.url} className={ROW_CARD} {...NEW_TAB}>
                    <span className={TILE}>
                      <FileText {...TILE_ICON} />
                    </span>
                    <span className="flex min-w-0 flex-col gap-1">
                      <span className={EYEBROW}>{copy("about.proof.newest")}</span>
                      <span className="font-semibold break-words">{page.title}</span>
                    </span>
                  </a>
                )}
                {report === null ? null : (
                  <Link href={`/scan/${report}`} className={ROW_CARD} data-testid={REPORT_TEST_ID}>
                    <span className="grid size-10 shrink-0 place-items-center">
                      <BrandMark size="lg" />
                    </span>
                    <span className="flex min-w-0 flex-col gap-1">
                      <span className={EYEBROW}>{copy("about.proof.report")}</span>
                      <span className="num font-semibold break-all">{report}</span>
                      <span className="text-primary inline-flex items-center gap-1 text-sm font-semibold">
                        {copy("about.proof.open")}
                        <ArrowRight size={14} strokeWidth={1.75} aria-hidden />
                      </span>
                    </span>
                  </Link>
                )}
              </div>
            </div>
          </section>
        )}

        <div className="border-base-300 border-t py-12 lg:py-16">
          <div className={INNER}>
            <ScoreTeaser />
          </div>
        </div>
      </main>
    </Surface>
  );
}
