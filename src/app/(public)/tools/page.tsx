// The free tools, at the address v1 and v2 published: the two page tools and the free scan, which
// is what v2's AI visibility check became. Each card shows what its tool returns, read off the
// example business.
import type React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CircleQuestionMark, Eye, Globe, ListChecks, Search, Sparkles } from "lucide-react";
import { bandOf } from "@/lib/measure/bands";
import { flowOpen, turned, turnedKey } from "@/lib/free-page/turn";
import type { ToolSlug } from "@/lib/analytics/ref";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { PUBLIC_ROUTE_SEO } from "../_seo/routes";
import { staticMetadata } from "../_seo/metadata";
import { WebsiteField } from "../_landing/WebsiteField";
import { EXAMPLES } from "../_how/specimen";
import { ExampleTag, FinishedPage } from "../_how/visuals";
import { BAND, LibraryPage, Tile, Compare } from "../_library/parts";
import { onPageChecks } from "./_check/checks";
import { EXAMPLE_FAQ, EXAMPLE_META, EXAMPLE_ON_PAGE, EXAMPLE_READABLE } from "./_check/example";
import { GoogleResult, Status } from "./_check/parts";
import { ToolClose } from "./_check/ToolClose";
import { TOOLS, type Tool } from "./_check/tools";

export const metadata: Metadata = staticMetadata(PUBLIC_ROUTE_SEO.tools);

const PAGE_TEST_ID = "tools";
const CARD = "card bg-base-100 shadow-(--shadow-card) w-full min-w-0";
const TILE = `${CARD} motion-safe:transition-transform motion-safe:duration-200 hover:-translate-y-0.5`;
const WELL = "rounded-box bg-base-200 flex min-w-0 flex-col gap-2 p-3";
const ICON = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;
const SMALL = "text-base-content/70 text-sm";
const SLASH = "/";
/** The on-page card shows the first three of its example's checks. */
const SHOWN = 3;
function CardHead(p: { icon: typeof Search; name: CopyKey; solid?: boolean }): React.JSX.Element {
  return (
    <div className="flex items-center gap-3">
      <Tile Icon={p.icon} tone={p.solid ? "solid" : "primary"} />
      <h2 className="card-title min-w-0 flex-1 text-lg">{copy(p.name)}</h2>
      <ExampleTag />
    </div>
  );
}

function OnPageExample(): React.JSX.Element {
  const checks = onPageChecks(EXAMPLE_ON_PAGE);
  const fine = checks.filter((c) => c.fine).length;
  return (
    <div className="rounded-box border-base-300 bg-base-100 flex min-w-0 flex-col border p-3">
      <span className="flex items-center gap-3 pb-2">
        <span
          aria-hidden
          className="radial-progress text-success text-xs font-bold after:hidden [--size:2.75rem] [--thickness:5px]"
          style={{ "--value": (fine / checks.length) * 100 } as React.CSSProperties}
        >
          <span className="text-base-content">
            {fine}
            {SLASH}
            {checks.length}
          </span>
        </span>
        <strong data-example>{copy("tools.fine.of", { fine, total: checks.length })}</strong>
      </span>
      <span className="divide-base-300 flex min-w-0 flex-col divide-y">
        {checks.slice(0, SHOWN).map((c) => (
          <span key={c.name} className="flex min-w-0 items-center justify-between gap-2 py-2 text-sm">
            <span>{copy(c.name)}</span>
            <Status fine={c.fine} />
          </span>
        ))}
      </span>
    </div>
  );
}

function ScanExample(): React.JSX.Element {
  const score = EXAMPLES.plumber.report.score;
  return (
    <div className={`${WELL} flex-row items-center`}>
      <span
        aria-hidden
        className="radial-progress text-warning after:hidden [--size:2.5rem] [--thickness:5px]"
        style={{ "--value": score } as React.CSSProperties}
      />
      <strong data-example>{copy("how.start.score", { score, max: 100 })}</strong>
      <span className="badge badge-soft badge-warning">{copy(`band.score.${bandOf(score)}` as CopyKey)}</span>
    </div>
  );
}

/** What a site tool's card shows of its example: a name a row, each with its icon and word. */
function RowsExample(p: { rows: readonly { name: string; end: React.ReactNode }[] }): React.JSX.Element {
  return (
    <div className="rounded-box border-base-300 bg-base-100 divide-base-300 flex min-w-0 flex-col divide-y border px-3 py-1">
      {p.rows.map((row) => (
        <span key={row.name} className="flex min-w-0 items-center justify-between gap-2 py-2 text-sm">
          <span>{row.name}</span>
          {row.end}
        </span>
      ))}
    </div>
  );
}

const LISTED_ROWS = ["tools.listed.opens", "tools.listed.read", "tools.listed.list"] as const;

/** What each tool's card shows: its icon, and its answer for the example business. */
const CARDS: Readonly<Record<ToolSlug, { icon: typeof Search; Example: () => React.JSX.Element }>> = {
  "website-not-showing-on-google": {
    icon: Globe,
    Example: () => <RowsExample rows={LISTED_ROWS.map((name) => ({ name: copy(name), end: <Status fine /> }))} />,
  },
  "can-chatgpt-read-my-website": {
    icon: Sparkles,
    Example: () => (
      <RowsExample
        rows={EXAMPLE_READABLE.found.slice(1).map((f) => ({ name: copy(`tools.readable.${f.fact}`), end: <span className="min-w-0 text-end font-semibold wrap-anywhere" data-example>{f.words}</span> }))}
      />
    ),
  },
  "faq-generator": {
    icon: CircleQuestionMark,
    Example: () => (
      <RowsExample
        rows={EXAMPLE_FAQ.items.slice(2).map(({ question, answer }) => ({
          name: question,
          end: <span className={`badge badge-soft badge-sm shrink-0 ${answer === null ? "" : "badge-success"}`}>{copy(answer === null ? "tools.faq.badge.open" : "tools.faq.badge.answered")}</span>,
        }))}
      />
    ),
  },
  "on-page-check": { icon: ListChecks, Example: OnPageExample },
  "meta-preview": { icon: Eye, Example: () => <GoogleResult tags={EXAMPLE_META} /> },
};

function ToolCard(p: { tool: Tool }): React.JSX.Element {
  const { path, name, line, cta, slug } = p.tool;
  const { icon, Example } = CARDS[slug];
  return (
    <li className="flex min-w-0">
      <Link href={path} className={TILE}>
        <div className="card-body gap-3">
          <CardHead icon={icon} name={name} />
          <Example />
          <span>{copy(line)}</span>
          <span className="text-primary mt-auto flex items-center gap-1 font-semibold">
            {copy(cta)}
            <ArrowRight {...ICON} />
          </span>
        </div>
      </Link>
    </li>
  );
}

export default function ToolsPage(): React.JSX.Element {
  return (
    <LibraryPage
      testId={PAGE_TEST_ID}
      title={copy("tools.title")}
      mark={copy("tools.title.mark")}
      lead={<p className="text-lg">{copy("tools.lead")}</p>}
      aside={
        <div className={`${CARD} border-primary/30 bg-primary/5 border-[1.5px]`}>
          <div className="card-body gap-3">
            <CardHead icon={Search} name={turnedKey("tools.scan.name")} solid />
            {flowOpen() ? <FinishedPage /> : <ScanExample />}
            <p>{turned("tools.scan.line")}</p>
            <WebsiteField />
            <p className={SMALL}>{turned("landing.hero.assurance")}</p>
          </div>
        </div>
      }
    >
      <section aria-label={copy("tools.list.label")} className={BAND}>
        <ul className="grid min-w-0 gap-3 sm:grid-cols-2">
          {TOOLS.map((tool) => (
            <ToolCard key={tool.slug} tool={tool} />
          ))}
        </ul>
      </section>
      <div className="flex min-w-0 flex-col gap-10 pt-6">
        <Compare variant="tools" />
        <ToolClose />
      </div>
    </LibraryPage>
  );
}
