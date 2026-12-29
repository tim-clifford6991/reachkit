// Our own AI search numbers, one card each, then other publishers' studies and how we counted.
import type React from "react";
import type { Metadata } from "next";
import { copy } from "@/lib/presentation/copy";
import { CostBars } from "@/ui/charts";
import { PUBLIC_ROUTE_SEO } from "../_seo/routes";
import { staticMetadata } from "../_seo/metadata";
import { JsonLd, articleSchemas, homeCrumb } from "../_seo/structured";
import { longDate } from "../_library";
import { BAND, BODY, CARD, LIST, LibraryPage, READ } from "../_library/parts";
import { STATISTICS as S } from "../_library/statistics";
import { ScoreTeaser } from "../_offer/asks";

export const metadata: Metadata = staticMetadata(PUBLIC_ROUTE_SEO.statistics);
// Equal to `expireTime`: the closing block's price is at most an hour older than the price checkout charges.
export const revalidate = 3600;

const PAGE_TEST_ID = "statistics";
const SMALL = "text-base-content/70 text-sm";
const NEW_TAB = { target: "_blank", rel: "noopener" } as const;

/** One number: its figure, one plain line, then the sentence that can be quoted alone. The head's card sits under the H1, so its heading is an h2. */
function StatisticCard(p: { s: (typeof S.found.items)[number]; head?: true }): React.JSX.Element {
  const s = p.s;
  const Heading = p.head ? "h2" : "h3";
  return (
    <section id={s.id} aria-labelledby={`${s.id}-h`} className={`${CARD} scroll-mt-20`}>
      <div className={BODY}>
        <Heading id={`${s.id}-h`} className="text-xl">
          {s.heading}
        </Heading>
        <p className="num text-primary text-4xl font-semibold">{s.figure}</p>
        <p className={SMALL}>{s.line}</p>
        {s.bars === undefined ? null : (
          <CostBars tall max={100} rows={s.bars.map((b) => ({ name: b.name, value: b.value, span: [0, b.amount] }))} />
        )}
        <p>{s.sentence}</p>
      </div>
    </section>
  );
}

export default function StatisticsPage(): React.JSX.Element {
  return (
    <LibraryPage
      testId={PAGE_TEST_ID}
      title={S.title}
      lead={
        <>
          <p className={SMALL}>{copy("library.checked.at", { date: longDate(S.checked) })}</p>
          <p className="text-lg">{S.lead}</p>
        </>
      }
      aside={<StatisticCard s={S.howOften} head />}
    >
      <JsonLd blocks={articleSchemas({ path: S.path, headline: S.title, modified: S.checked, trail: [homeCrumb()] })} />
      <div className={READ}>
        <section className="flex min-w-0 flex-col gap-4 pb-6">
          <div className="flex min-w-0 flex-col gap-2">
            <h2>{S.found.heading}</h2>
            <p>{S.found.line}</p>
          </div>
          {S.found.items.map((s) => (
            <StatisticCard key={s.id} s={s} />
          ))}
        </section>

        <section className={`flex min-w-0 flex-col gap-4 ${BAND}`}>
          <div className="flex min-w-0 flex-col gap-2">
            <h2>{S.others.heading}</h2>
            <p>{S.others.line}</p>
          </div>
          <ul className="list text-base">
            {S.others.items.map((study) => (
              <li key={study.href} className="list-row px-0">
                <div className="list-col-grow flex min-w-0 flex-col gap-1">
                  <p>{study.sentence}</p>
                  <a href={study.href} className="link link-primary inline-flex min-h-11 items-center self-start break-words" {...NEW_TAB}>
                    {study.label}
                  </a>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="flex min-w-0 flex-col gap-4 pt-6">
          <h2>{S.method.heading}</h2>
          <ul className={LIST}>
            {S.method.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      </div>
      <div className="pt-6">
        <ScoreTeaser />
      </div>
    </LibraryPage>
  );
}
