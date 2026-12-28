// The cost page's customers: each one's last 30 days with its margin, then the chosen one's articles, scans and the
// calls tied to neither, which together are its total. The one shown is `?site=`.
import type React from "react";
import Link from "next/link";
import { CARD_FEES, PRICE_TAX, USD_PER_EUR } from "@/lib/config/constants";
import type { ArticleEnd, Average, Customer, ScanEnd, ScanKind, Split } from "@/lib/costs/customer";
import { atLoss, MONTH_DAYS, type CustomerLine } from "@/lib/costs/site-day";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { cents, DATED, dayIn, eur, euros, Head, NUM, Scroll, SHORT_DAY, STACKED, STACKED_OFF, TABLE, TWO_PLACES, WHOLE } from "./parts";

export const CUSTOMER_ANCHOR = "customer";
/** A figure with nothing to read it from. */
const NONE = "—";
const MUTED = "text-sm text-base-content/70";
const FINE = "text-xs text-base-content/70";
/** On a phone a customer's two figures share a line under its name. */
const SIDE = `${NUM} max-sm:inline-block! max-sm:pr-4!`;
/** Below `sm` the heads are gone, so each figure carries its own. */
const PHONE = "pr-1.5 text-base-content/70 sm:hidden";
/** A customer at a loss: the one filled badge in the list. */
const LOSS = "badge badge-error font-semibold";
/** The least difference a figure at two decimals can show. */
const GAP_CENTS = 0.01;

const ENDED = {
  live: { key: "overview.costs.end.live", badge: "badge badge-soft badge-success" },
  waiting: { key: "overview.costs.end.waiting", badge: "badge badge-soft" },
  writing: { key: "overview.costs.end.writing", badge: "badge badge-soft" },
  stopped: { key: "overview.costs.end.stopped", badge: "badge badge-soft badge-warning" },
  attention: { key: "overview.costs.end.attention", badge: "badge badge-soft badge-warning" },
  down: { key: "overview.costs.end.down", badge: "badge badge-soft" },
  test: { key: "overview.costs.end.test", badge: "badge badge-ghost" },
  done: { key: "overview.costs.end.done", badge: "badge badge-soft badge-success" },
  short: { key: "overview.costs.end.short", badge: "badge badge-soft badge-warning" },
  failed: { key: "overview.costs.end.failed", badge: "badge badge-soft badge-error" },
  running: { key: "overview.costs.end.running", badge: "badge badge-soft" },
} as const satisfies Record<ArticleEnd | ScanEnd, { key: CopyKey; badge: string }>;

const KIND = {
  weekly: "overview.costs.activity.weekly",
  onboarding: "overview.costs.activity.onboarding",
  rescore: "overview.costs.activity.rescore",
  free_scan: "overview.costs.activity.free_scan",
} as const satisfies Record<ScanKind, CopyKey>;

/** What a row says about its own figures, under its name and again under the chosen customer's. */
const daysOf = (line: CustomerLine): string[] => (line.days < MONTH_DAYS ? [copy("overview.costs.customers.days", { days: WHOLE.format(line.days) })] : []);
const priceOf = (line: CustomerLine): string[] => (line.paying && !line.priceRead ? [copy("overview.costs.customers.price.unread", { price: euros(line.priceEurCents / 100) })] : []);

/** Adding 0 turns "-0", a loss under half a per cent, into "0". */
const share = (line: CustomerLine): string => WHOLE.format(Math.round((line.leftEurCents / line.netEurCents) * 100) + 0);

export function Customers(p: { lines: readonly CustomerLine[]; shown: string | undefined }): React.JSX.Element {
  const title = copy("overview.costs.customers.title");
  return (
    <>
      {p.lines.length === 0 ? (
        <p className={MUTED}>{copy("overview.costs.customers.empty")}</p>
      ) : (
        <Scroll label={title} long>
          <table className={`${TABLE} ${STACKED}`}>
            <Head cols={[copy("overview.costs.col.site"), copy("overview.costs.col.cost"), copy("overview.costs.col.margin")]} />
            <tbody>
              {p.lines.map((line) => (
                <tr key={line.siteId} className={line.siteId === p.shown ? "bg-base-200" : undefined}>
                  <td className="min-w-0">
                    <span className="flex flex-col">
                      <Link
                        href={`?site=${line.siteId}#${CUSTOMER_ANCHOR}`}
                        prefetch={false}
                        aria-current={line.siteId === p.shown ? "true" : undefined}
                        className="link link-primary flex min-h-11 items-center font-mono break-all sm:min-h-6"
                      >
                        {line.domain}
                      </Link>
                      {line.paying ? null : <span className={FINE}>{copy("overview.costs.customers.unpaid")}</span>}
                      {[...daysOf(line), ...priceOf(line)].map((sub) => (
                        <span key={sub} className={FINE}>
                          {sub}
                        </span>
                      ))}
                    </span>
                  </td>
                  <td className={SIDE}>
                    <span className={PHONE}>{copy("overview.costs.col.cost")}</span>
                    {eur(line.costEurCents / 100)}
                  </td>
                  <td className={SIDE}>
                    <span className={PHONE}>{copy("overview.costs.col.margin")}</span>
                    {line.leftEurCents < 0 ? (
                      <span className="inline-flex flex-wrap items-center gap-1">
                        <span className={atLoss(line) ? LOSS : undefined}>{copy("overview.costs.customers.lost", { lost: TWO_PLACES.format(-line.leftEurCents / 100) })}</span>
                        <span>{copy("overview.costs.customers.lost.at", { price: euros(line.priceEurCents / 100) })}</span>
                      </span>
                    ) : (
                      copy("overview.costs.customers.margin", { margin: share(line), price: euros(line.priceEurCents / 100) })
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
      )}
      <p className={FINE}>
        <span className="block">{copy("overview.costs.customers.note", { vat: euros(PRICE_TAX.rate * 100) })}</span>
        <span className="block">{copy("overview.costs.customers.note.price")}</span>
        {copy("overview.costs.customers.note.rates", {
          card: euros((CARD_FEES.card + CARD_FEES.billing) * 100),
          fixed: euros(CARD_FEES.fixedEurCents / 100),
          rate: String(USD_PER_EUR.rate),
          day: dayIn(DATED, USD_PER_EUR.asOf),
        })}
      </p>
    </>
  );
}

function Tile(p: { name: string; figure: string; subs: readonly string[]; loss?: boolean }): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p className="eyebrow">{p.name}</p>
      <p className={`figure text-2xl leading-none ${p.loss === true ? "text-error" : ""}`}>{p.figure}</p>
      {p.subs.map((sub) => (
        <p key={sub} className={MUTED}>
          {sub}
        </p>
      ))}
    </div>
  );
}

const meanOf = (mean: Average): string => (mean.cents === null ? NONE : cents(mean.cents));

const counted = (key: "overview.costs.customer.article.of" | "overview.costs.customer.weekly.of" | "overview.costs.customer.unassigned", count: number): string =>
  count === 1 ? copy(`${key}.one`) : copy(`${key}.other`, { count: WHOLE.format(count) });

function Money(p: { split: Split }): React.JSX.Element {
  return (
    <>
      <td className={`${NUM} ${STACKED_OFF}`}>{cents(p.split.aiCents)}</td>
      <td className={`${NUM} ${STACKED_OFF}`}>{cents(p.split.searchCents)}</td>
      <td className={NUM}>
        {cents(p.split.totalCents)}
        <span className={`${FINE} block sm:hidden`}>{copy("overview.costs.customers.sub", { ai: cents(p.split.aiCents), search: cents(p.split.searchCents) })}</span>
      </td>
    </>
  );
}

const MONEY = ["overview.costs.col.ai", "overview.costs.col.search", "overview.costs.col.total"] as const satisfies readonly CopyKey[];

const ARTICLE = "overview.costs.col.article", SCAN = "overview.costs.col.scan";

interface Row {
  id: string;
  name: string;
  sub: string;
  whole: boolean;
  end: keyof typeof ENDED;
  split: Split;
}

/** One long list, closed until it is opened; an empty one is left out. */
function Lines(p: { title: string; col: CopyKey; rows: readonly Row[]; testId: string }): React.JSX.Element | null {
  if (p.rows.length === 0) return null;
  return (
    <details className="collapse collapse-arrow card-border min-w-0 bg-base-100" data-testid={p.testId}>
      <summary className="collapse-title font-semibold">{p.title}</summary>
      <div className="collapse-content min-w-0">
        <Scroll label={p.title} long>
          <table className={`${TABLE} ${STACKED}`}>
            <Head cols={[p.col, "overview.costs.col.status" as const, ...MONEY].map((key) => copy(key))} />
            <tbody>
              {p.rows.map((row) => (
                <tr key={row.id}>
                  <td className="min-w-0">
                    <span className="flex flex-col">
                      <span className="break-words">{row.name}</span>
                      <span className={FINE}>{row.sub}</span>
                      {row.whole ? null : <span className={FINE}>{copy("overview.costs.customer.part")}</span>}
                    </span>
                  </td>
                  <td>
                    <span className={ENDED[row.end].badge}>{copy(ENDED[row.end].key)}</span>
                  </td>
                  <Money split={row.split} />
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
      </div>
    </details>
  );
}

const sumOf = (rows: readonly { split: Split }[]): Split =>
  rows.reduce((sum, { split }) => ({ calls: sum.calls + split.calls, aiCents: sum.aiCents + split.aiCents, searchCents: sum.searchCents + split.searchCents, totalCents: sum.totalCents + split.totalCents }), { calls: 0, aiCents: 0, searchCents: 0, totalCents: 0 });

export function CustomerDetail(p: { line: CustomerLine; customer: Customer | null }): React.JSX.Element {
  const { line, customer } = p;
  if (customer === null) {
    return (
      <div role="alert" className="alert alert-soft alert-warning">
        {copy("overview.costs.customer.unreadable")}
      </div>
    );
  }
  const margin = [
    copy(line.leftEurCents < 0 ? "overview.costs.customer.margin.lost" : "overview.costs.customer.margin.of", { left: TWO_PLACES.format(Math.abs(line.leftEurCents) / 100), net: TWO_PLACES.format(line.netEurCents / 100), price: euros(line.priceEurCents / 100) }),
    ...(line.paying ? [] : [copy("overview.costs.customer.margin.today")]),
    ...priceOf(line),
    ...daysOf(line),
  ];
  const count = (key: CopyKey, of: number) => copy(key, { count: WHOLE.format(of) });
  const articles = count("overview.costs.customer.articles", customer.articles.length);
  const scans = count("overview.costs.customer.scans", customer.scans.length);
  const parts: readonly [string, Split][] = [
    [articles, sumOf(customer.articles)],
    [scans, sumOf(customer.scans)],
    [count("overview.costs.customer.edits", customer.edits.count), customer.edits.split],
    [counted("overview.costs.customer.unassigned", customer.unassigned.calls), customer.unassigned],
  ];
  return (
    <>
      <div className="grid min-w-0 grid-cols-2 items-start gap-4 lg:grid-cols-4" data-testid="costs-customer-figures">
        <Tile name={copy("overview.costs.customer.month")} figure={eur(line.costEurCents / 100)} subs={[copy("overview.costs.customer.month.of", { cents: TWO_PLACES.format(line.cell.judgedCents) }), ...daysOf(line)]} />
        <Tile name={copy("overview.costs.customer.margin")} figure={`${share(line)}%`} subs={margin} loss={atLoss(line)} />
        <Tile name={copy("overview.costs.customer.article")} figure={meanOf(customer.article)} subs={[counted("overview.costs.customer.article.of", customer.article.of), copy("overview.costs.customer.article.low")]} />
        <Tile name={copy("overview.costs.customer.weekly")} figure={meanOf(customer.weekly)} subs={[counted("overview.costs.customer.weekly.of", customer.weekly.of)]} />
      </div>
      {Math.abs(customer.total.totalCents - line.cell.judgedCents) < GAP_CENTS ? null : (
        <div role="alert" className="alert alert-soft alert-warning" data-testid="costs-customer-gap">
          {copy("overview.costs.customer.gap", { listed: cents(customer.total.totalCents), ledger: cents(line.cell.judgedCents) })}
        </div>
      )}
      <Scroll label={copy("overview.costs.customer.parts")}>
        <table className={`${TABLE} ${STACKED}`} data-testid="costs-customer-parts">
          <Head cols={[copy("overview.costs.customer.parts"), ...MONEY.map((key) => copy(key))]} />
          <tbody>
            {parts.map(([name, split]) => (
              <tr key={name}>
                <td className="min-w-0">{name}</td>
                <Money split={split} />
              </tr>
            ))}
            <tr className="font-semibold">
              <td>{copy("overview.costs.col.total")}</td>
              <Money split={customer.total} />
            </tr>
          </tbody>
        </table>
      </Scroll>
      <Lines
        title={articles}
        col={ARTICLE}
        testId="costs-customer-articles"
        rows={customer.articles.map((row) => ({ ...row, name: row.title ?? copy("overview.costs.customer.untitled"), sub: dayIn(SHORT_DAY, row.day) }))}
      />
      <Lines
        title={scans}
        col={SCAN}
        testId="costs-customer-scans"
        rows={customer.scans.map((row) => ({ ...row, name: copy("overview.costs.customer.week", { day: dayIn(SHORT_DAY, row.week) }), sub: copy("overview.costs.customer.ran", { kind: copy(KIND[row.kind]), day: dayIn(SHORT_DAY, row.day) }) }))}
      />
      <p className={FINE}>
        <span className="block">{copy("overview.costs.customer.note")}</span>
        {copy("overview.costs.customer.note.bases")}
      </p>
    </>
  );
}
