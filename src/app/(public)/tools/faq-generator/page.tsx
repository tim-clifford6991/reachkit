// The questions a website's buyers ask, each with its answer in the website's own words and the page it stands on, or left open.
import type React from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { Check, CircleQuestionMark } from "lucide-react";
import { copy } from "@/lib/presentation/copy";
import { escapeHtml } from "@/lib/publish/render/markdown";
import { PUBLIC_ROUTE_SEO } from "../../_seo/routes";
import { staticMetadata } from "../../_seo/metadata";
import { BAND, BODY, CARD, Tile } from "../../_library/parts";
import { CopyPage } from "../../first-page/[leadId]/copy-page";
import { EXAMPLE_FAQ } from "../_check/example";
import { faqOf, type Faq } from "../_check/faq";
import { Explained, fromWhere, pagePlace, ResultHead, RESULT_ID, Said } from "../_check/parts";
import type { SiteRead } from "../_check/read";
import { notTheSite } from "../_check/site";
import { ReadProblem } from "../_check/ToolForm";
import { ToolPage, type Answer, type ToolQuery } from "../_check/ToolPage";

export const metadata: Metadata = staticMetadata(PUBLIC_ROUTE_SEO.faqGenerator);

// Rendered per request, so its scripts carry the nonce the middleware's policy names.
export const dynamic = "force-dynamic";

const SLUG = "faq-generator";

async function check(site: SiteRead): Promise<Answer<Faq> | null> {
  if (!site.ok && site.problem === "robots") return { found: { url: site.url, state: "closed", pages: 0, items: [] }, unused: true };
  if (!site.ok || notTheSite(site)) return null;
  const found = await faqOf(site, await headers());
  return found.state === "written" ? { found, next: "tools.faq.next" } : { found, unused: true };
}

function Result(p: { found: Faq; example: boolean }): React.JSX.Element {
  const { url, state, pages, items } = p.found;
  const site = pagePlace(url);
  if (state !== "written") return <ReadProblem line={copy(`tools.faq.${state}`, { site })} />;
  const answered = items.flatMap(({ question, answer }) => (answer === null ? [] : [{ question, ...answer }]));
  const open = items.filter(({ answer }) => answer === null);
  const wide = answered.length === 0 || open.length === 0 ? "md:col-span-2" : "";
  return (
    <section aria-labelledby={RESULT_ID} className={`flex min-w-0 flex-col gap-6 ${BAND}`} data-testid="faq-result">
      <div className="flex min-w-0 flex-col gap-2">
        <ResultHead heading={copy("tools.faq.result", { site })} place={site} example={p.example} />
        <p>
          {copy(pages === 1 ? "tools.faq.read.one" : "tools.faq.read.many", { n: pages })}
          {answered.length === 0 ? null : ` ${copy("tools.faq.read.copied")}`}
        </p>
      </div>
      <div className="grid min-w-0 items-start gap-4 md:grid-cols-2">
        {answered.length === 0 ? null : (
          <div className={`${CARD} ${wide}`}>
            <div className={BODY}>
              <h3 className="text-base font-semibold">{copy("tools.faq.answered")}</h3>
              <ul className="list min-w-0">
                {answered.map((each) => (
                  <Said key={each.question} Icon={Check} tone="success" name={each.question} from={fromWhere(each.url)}>
                    <span data-example>{each.words}</span>
                  </Said>
                ))}
              </ul>
              {p.example ? null : (
                <CopyPage
                  html={answered.map((each) => `<h3>${escapeHtml(each.question)}</h3><p>${escapeHtml(each.words)}</p>`).join("")}
                  markdown={answered.map((each) => `${each.question}\n${each.words}`).join("\n\n")}
                  words={{ label: copy("tools.faq.copy"), copied: copy("tools.faq.copied"), done: copy("tools.faq.copy.done"), failed: copy("tools.faq.copy.failed") }}
                />
              )}
            </div>
          </div>
        )}
        {open.length === 0 ? null : (
          <div className={`${CARD} ${wide}`}>
            <div className={BODY}>
              <h3 className="text-base font-semibold">{copy("tools.faq.open")}</h3>
              <p className="text-base-content/70 text-sm">{copy("tools.faq.open.line")}</p>
              <ul className="list min-w-0">
                {open.map(({ question }) => (
                  <li key={question} className="list-row min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center">
                    <Tile Icon={CircleQuestionMark} tone="muted" />
                    <span className="font-semibold wrap-anywhere">{question}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>
      {open.length === 0 ? null : (
        <Explained name="tools.faq.gaps">
          <p>{copy("tools.faq.gaps.line")}</p>
        </Explained>
      )}
      <div className="text-base-content/70 space-y-2 text-sm">
        <p>{copy("tools.faq.note")}</p>
        <p>{copy("tools.faq.note.ai")}</p>
      </div>
    </section>
  );
}

export default function FaqGeneratorPage(p: { searchParams: ToolQuery }): React.JSX.Element {
  return (
    <ToolPage slug={SLUG} query={p.searchParams} home example={EXAMPLE_FAQ} check={check} Result={Result}>
      {(["where", "google"] as const).map((each) => (
        <Explained key={each} name={`tools.faq.${each}`}>
          <p>{copy(`tools.faq.${each}.line`)}</p>
        </Explained>
      ))}
    </ToolPage>
  );
}
