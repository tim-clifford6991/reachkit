// The free page's screen (boards rDraftA, rDraftPhone, rDraftStates): the header, the article as its hosted page draws it in a browser
// frame, the report's searches, and the report's price card beside them; one DOM order, the phone's, with the card placed at `lg`.
import type React from "react";
import Link from "next/link";
import { Clock } from "lucide-react";
import { copy } from "@/lib/presentation/copy";
import { copyInto } from "@/lib/presentation/copy/reader";
import { hostFor } from "@/lib/publish/destinations/hosted/label";
import { parseMarkdown, renderMarkdownHtml } from "@/lib/publish/render/markdown";
import { Surface } from "@/ui/layout";
import { QuietCardBody, QuietPage } from "@/app/_quiet/QuietCard";
import { framedBodyHtml, readingMinutes, withoutRepeatedTitle } from "@/app/(hosted)/hosted-page/[[...slug]]/body";
import { startReportCheckout } from "../../scan/[domain]/_address/checkout";
import { MissingPagesList } from "../../scan/[domain]/_modules/missing-pages";
import { PriceCard } from "../../scan/[domain]/_modules/pricing";
import { CopyPage } from "./copy-page";
import type { FirstPageState } from "./state";

type Written = Extract<FirstPageState, { kind: "written" }>;

const CHIP = "badge badge-soft badge-sm h-auto min-h-6 py-1 text-start whitespace-normal";

/** The report's own address, where every quiet state leads on. */
function ReportLink(p: { domain: string }): React.JSX.Element {
  return (
    <Link href={`/scan/${p.domain}`} className="btn btn-soft btn-primary btn-sm">
      {copy("first-page.report")}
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

function Header(p: { state: Written; html: string; markdown: string }): React.JSX.Element {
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
      <CopyPage
        html={p.html}
        markdown={p.markdown}
        words={{
          label: copy("first-page.copy"),
          copied: copy("setup.destination.guide.copied"),
          done: copy("first-page.copy.done"),
          failed: copy("first-page.copy.failed"),
        }}
      />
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
  return (
    <WithOffer domain={state.domain} scanId={state.scanId}>
      <Header state={state} html={renderMarkdownHtml(markdown)} markdown={markdown} />
      <figure className="flex min-w-0 flex-col gap-2" data-testid="first-page-article">
        <div className="mockup-browser border-base-300 bg-base-100 border">
          <div className="mockup-browser-toolbar">
            <div className="input h-auto w-full min-w-0 flex-wrap gap-2 py-1">
              <span className="min-w-0 font-mono break-all whitespace-normal">{slug === undefined ? host : `${host}/${slug}`}</span>
              <span className="badge badge-sm">{copy("first-page.not-live")}</span>
            </div>
          </div>
          <div lang={state.language} className="border-base-300 flex min-w-0 flex-col gap-2 border-t px-5 py-6 md:px-8">
            <h2 className="text-2xl font-bold text-balance">{state.title}</h2>
            <p className="text-base-content/70 text-sm">{say("hosted.readingTime", { minutes: String(readingMinutes(state.markdown)) })}</p>
            <div className="prose max-w-none" dangerouslySetInnerHTML={{ __html: framedBodyHtml({ bodyMd: state.markdown, title: state.title, say }) }} />
          </div>
        </div>
        <figcaption className="text-base-content/70 text-xs">{copy("first-page.caption")}</figcaption>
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
    case "failed":
      return <QuietPage icon={Clock} heading={copy("first-page.failed.title")} lines={[copy(state.cause)]} actions={<ReportLink domain={state.domain} />} testId="first-page-failed" />;
    default: {
      const exhaustive: never = state;
      return exhaustive;
    }
  }
}
