// The free page's screen (boards rDraftA, rDraftPhone, rDraftStates): the header, the article as its hosted page draws it in a browser
// frame, the report's searches, and the report's price card beside them; one DOM order, the phone's, with the card placed at `lg`.
import type React from "react";
import { Fragment } from "react";
import Link from "next/link";
import { CircleCheck, Clock, Link as LinkIcon } from "lucide-react";
import { WEEK_PLAN } from "@/lib/config/constants";
import { formatMailDay } from "@/lib/mail/blocks/format";
import { copy } from "@/lib/presentation/copy";
import { copyInto } from "@/lib/presentation/copy/reader";
import { hostFor } from "@/lib/publish/destinations/hosted/label";
import { parseMarkdown, renderMarkdownHtml } from "@/lib/publish/render/markdown";
import { Surface } from "@/ui/layout";
import { QuietCardBody, QuietPage } from "@/app/_quiet/QuietCard";
import { framedSections, readingMinutes, withoutRepeatedTitle } from "@/app/(hosted)/hosted-page/[[...slug]]/body";
import { startReportCheckout } from "../../scan/[domain]/_address/checkout";
import { MissingPagesList } from "../../scan/[domain]/_modules/missing-pages";
import { PriceCard } from "../../scan/[domain]/_modules/pricing";
import { CopyPage } from "./copy-page";
import type { FirstPageState } from "./state";

type Written = Extract<FirstPageState, { kind: "written" }>;
type Section = NonNullable<Written["section"]>;

/** How many of a section's pages a note names before it counts the rest. */
const NOTE_PAGES = 3;
/** At `xl` the frame's own grid holds the notes' column; its chrome moves onto the article's cells so the notes sit outside it. */
const NOTED = "xl:grid xl:grid-cols-[13rem_minmax(0,1fr)] xl:gap-x-6 xl:overflow-visible xl:rounded-none xl:border-0 xl:bg-transparent";
const CELL = "xl:col-start-2 xl:border-x xl:border-base-300 xl:bg-base-100";

/** A source address as host and path, never a link: nothing leads the reader off their page. */
const addressOf = (url: string): string => {
  try {
    const at = new URL(url);
    return `${at.hostname.replace(/^www\./, "")}${at.pathname.replace(/\/+$/, "")}`;
  } catch {
    return url;
  }
};

/** One section's note: the opening says its search, a section the pages it was written from, and one with none says so. */
function Note(p: { heading: string | null; section: Section; built: NonNullable<Section["built"]>; pad: string }): React.JSX.Element {
  const from = p.built.find((entry) => entry.heading === p.heading)?.from ?? [];
  const rest = from.length - NOTE_PAGES;
  const [before = "", after = ""] = copy("free-page.source", { source: "\n" }).split("\n");
  const line = "text-base-content/70 text-sm";
  return (
    <div className={`flex min-w-0 flex-col gap-1 px-5 pt-6 md:px-8 xl:col-start-1 xl:px-0 ${p.pad}`}>
      {p.heading === null ? (
        <p className={line}>{copy("first-page.note.search", { search: p.section.target.keyword, volume: p.section.target.volume.toLocaleString("en-US") })}</p>
      ) : from.length === 0 ? (
        <p className={line}>{copy("first-page.note.none")}</p>
      ) : (
        <>
          {from.slice(0, NOTE_PAGES).map((url) => (
            <p key={url} className={`${line} flex min-w-0 items-start gap-1`}>
              <LinkIcon size={14} strokeWidth={1.75} className="mt-1 shrink-0" aria-hidden />
              <span className="min-w-0">
                {before}
                <span className="font-mono break-all">{addressOf(url)}</span>
                {after}
              </span>
            </p>
          ))}
          {rest > 0 ? <p className={line}>{rest === 1 ? copy("first-page.note.more.one") : copy("first-page.note.more", { n: rest })}</p> : null}
        </>
      )}
    </div>
  );
}

const CHIP = "badge badge-soft badge-sm h-auto min-h-6 py-1 text-start whitespace-normal";

/** The report's own address, where every quiet state leads on. */
function ReportLink(p: { domain: string }): React.JSX.Element {
  return (
    <Link href={`/scan/${p.domain}`} className="btn btn-soft btn-primary btn-sm">
      {copy("first-page.report")}
    </Link>
  );
}

/** After payment the app is where the reader goes on. */
function OverviewLink(): React.JSX.Element {
  return (
    <Link href="/app" className="btn btn-soft btn-primary btn-sm">
      {copy("first-page.overview")}
    </Link>
  );
}

/** The page's two columns from `lg`: the card starts at the header's row, so Start is in the first viewport at 1280×800. */
function WithOffer(p: { domain: string; scanId: string; children: React.ReactNode }): React.JSX.Element {
  const start = startReportCheckout.bind(null, p.domain, p.scanId);
  return (
    <Surface
      arms={{
        compact: { kind: "declared", note: "the header, the article frame, the searches, then the price card" },
        medium: { kind: "same-as-below" },
        wide: { kind: "declared", note: "the page beside the price card at minmax(0,23rem), the card sticky" },
      }}
    >
      <main className="mx-auto grid w-full max-w-7xl min-w-0 gap-6 px-4 py-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,23rem)] lg:gap-8">
        <div className="flex min-w-0 flex-col gap-6">{p.children}</div>
        <div id="start" className="min-w-0 scroll-mt-20 lg:sticky lg:top-20 lg:col-start-2 lg:row-start-1 lg:self-start">
          <PriceCard startAction={start} />
        </div>
      </main>
    </Surface>
  );
}

function Header(p: { state: Written }): React.JSX.Element {
  const { section, beats } = p.state;
  return (
    <header className="flex min-w-0 flex-col gap-3">
      <span className="badge badge-success badge-sm self-start font-semibold">{copy("free-page.badge")}</span>
      <h1 className="text-3xl font-bold text-balance md:text-4xl">{copy("first-page.title")}</h1>
      <p className="text-base-content/70">{copy("first-page.lead")}</p>
      {section === null ? null : (
        <ul role="list" className="flex min-w-0 flex-wrap gap-1.5">
          <li className={CHIP}>{copy("first-page.chip.search", { search: section.target.keyword })}</li>
          <li className={CHIP}>{copy("report.missing.volume", { volume: section.target.volume.toLocaleString("en-US") })}</li>
          <li className={CHIP}>{beats === null ? copy("place.report.first-page.rival") : copy("first-page.chip.beats", { competitor: beats })}</li>
        </ul>
      )}
    </header>
  );
}

function WrittenPage(p: { state: Written }): React.JSX.Element {
  const { state } = p;
  const say = (key: Parameters<typeof copy>[0], vars?: Record<string, string | number>): string => copyInto(state.language, key, vars);
  // The clipboard holds the article alone: its title, then the body, in the bytes the hosted template publishes.
  const blocks = parseMarkdown(state.markdown);
  const titled = withoutRepeatedTitle(blocks, state.title).length < blocks.length;
  const markdown = titled ? state.markdown : `# ${state.title}\n\n${state.markdown}`;
  const slug = state.section?.slug.text;
  const host = hostFor({ label: null, domain: state.domain });
  const parts = framedSections({ bodyMd: state.markdown, title: state.title, say });
  // No notes unless a section names a page and the drawn sections pair, in order, with the stored ones: never a guess.
  const built = state.section?.built;
  const headings = parts.flatMap((part) => (part.heading === null ? [] : [part.heading]));
  const noted =
    state.section !== null &&
    built !== undefined &&
    built.some((entry) => entry.from.length > 0) &&
    built.length === headings.length &&
    built.every((entry, i) => entry.heading === headings[i]);
  const rows = noted ? parts : [{ heading: null, html: parts.map((part) => part.html).join("\n") }];
  const cell = noted ? CELL : "";
  return (
    <WithOffer domain={state.domain} scanId={state.scanId}>
      <Header state={state} />
      <figure className="flex min-w-0 flex-col gap-2" data-testid="first-page-article">
        <div className={`mockup-browser border-base-300 bg-base-100 border ${noted ? NOTED : ""}`}>
          <div className={`mockup-browser-toolbar ${noted ? `${CELL} xl:rounded-t-box xl:my-0 xl:border-t xl:py-3` : ""}`}>
            <div className="input h-auto w-full min-w-0 flex-wrap gap-2 py-1">
              <span className="min-w-0 font-mono break-all whitespace-normal">{slug === undefined ? host : `${host}/${slug}`}</span>
              <span className="badge badge-sm">{copy("first-page.not-live")}</span>
            </div>
          </div>
          {noted ? <p className="text-primary hidden text-xs font-semibold tracking-wide uppercase xl:col-start-1 xl:block xl:pt-6">{copy("first-page.notes.heading")}</p> : null}
          <div lang={state.language} className={`border-base-300 flex min-w-0 flex-col gap-2 border-t px-5 pt-6 md:px-8 ${cell}`}>
            <h2 className="text-2xl font-bold text-balance">{state.title}</h2>
            <p className="text-base-content/70 text-sm">{say("hosted.readingTime", { minutes: String(readingMinutes(state.markdown)) })}</p>
          </div>
          {rows.map((part, i) => {
            const pad = !noted ? "" : part.heading === null ? "xl:pt-2" : "xl:pt-6";
            const last = i < rows.length - 1 ? "" : noted ? "pb-6 xl:rounded-b-box xl:border-b" : "pb-6";
            return (
              <Fragment key={`${i}-${part.heading ?? ""}`}>
                {noted ? <Note heading={part.heading} section={state.section!} built={built} pad={pad} /> : null}
                <div lang={state.language} className={`prose max-w-none min-w-0 px-5 pt-2 md:px-8 ${cell} ${pad} ${last}`} dangerouslySetInnerHTML={{ __html: part.html }} />
              </Fragment>
            );
          })}
        </div>
        <figcaption className="text-base-content/70 text-xs">{copy("first-page.caption")}</figcaption>
        <CopyPage
          html={renderMarkdownHtml(markdown)}
          markdown={markdown}
          words={{
            label: copy("first-page.copy"),
            copied: copy("setup.destination.guide.copied"),
            done: copy("first-page.copy.done", { weekPages: WEEK_PLAN.days }),
            failed: copy("first-page.copy.failed"),
          }}
        />
      </figure>
      <MissingPagesList pages={state.missing} freeSearch={state.section?.target.keyword ?? null} here={copy("first-page.list.here")} />
    </WithOffer>
  );
}

export function FirstPageView(p: { state: Exclude<FirstPageState, { kind: "removed" }> }): React.JSX.Element {
  const { state } = p;
  switch (state.kind) {
    case "written":
      return <WrittenPage state={state} />;
    // Nothing polls: the line says the mail brings it, which is true whether or not the reader stays.
    case "writing":
      return (
        <WithOffer domain={state.domain} scanId={state.scanId}>
          <QuietCardBody icon={Clock} heading={copy("first-page.writing.title")} lines={[copy("first-page.writing.line")]} actions={<ReportLink domain={state.domain} />} testId="first-page-writing" />
        </WithOffer>
      );
    // Paid: no article, no Copy the Page and no price card, since a copy pasted by hand would compete with the page we publish.
    case "yours": {
      const dated = state.day !== null && state.search !== null ? copy("first-page.paid.yours.dated", { day: formatMailDay(state.day), search: state.search }) : copy("first-page.paid.yours.line");
      return <QuietPage icon={CircleCheck} tone="ok" heading={copy("first-page.paid.yours.title")} lines={[dated, copy("offer.week")]} actions={<OverviewLink />} testId="first-page-yours" />;
    }
    case "live": {
      const address = (
        <a href={state.url} className="link font-mono break-all">
          {state.url}
        </a>
      );
      return <QuietPage icon={CircleCheck} tone="ok" heading={copy("first-page.paid.live.title")} lines={[copy("first-page.paid.live.line", { search: state.search }), address]} actions={<OverviewLink />} testId="first-page-live" />;
    }
    case "failed":
      return (
        <WithOffer domain={state.domain} scanId={state.scanId}>
          <QuietCardBody icon={Clock} heading={copy("first-page.failed.title")} lines={[copy(state.cause, { weekPages: WEEK_PLAN.days })]} actions={<ReportLink domain={state.domain} />} testId="first-page-failed" />
        </WithOffer>
      );
    default: {
      const exhaustive: never = state;
      return exhaustive;
    }
  }
}
