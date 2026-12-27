// What a text reader finds on a website: the five things customers ask first, quoted from its own pages, and whether its
// rules let ChatGPT's search reader in. ChatGPT itself is never asked, so nothing here says what it would answer.
import type React from "react";
import type { Metadata } from "next";
import { Building2, Clock, FileText, MapPin, Phone, Tag, TriangleAlert, type LucideIcon } from "lucide-react";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { parseMarkup } from "@/lib/markup";
import { PUBLIC_ROUTE_SEO } from "../../_seo/routes";
import { staticMetadata } from "../../_seo/metadata";
import { BAND, BODY, CARD } from "../../_library/parts";
import { EXAMPLE_READABLE } from "../_check/example";
import { FACTS, factsFound, type Fact, type Readable } from "../_check/facts";
import { linesOf, tooFewWords } from "../_check/lines";
import { Explained, OtherTool, pagePlace, ResultHead, RESULT_ID, Said } from "../_check/parts";
import type { SiteRead } from "../_check/read";
import { letsIn, notTheSite, pagesFor, readMore, rulesOf } from "../_check/site";
import { ReadProblem } from "../_check/ToolForm";
import { ToolPage, type Answer, type ToolQuery } from "../_check/ToolPage";

export const metadata: Metadata = staticMetadata(PUBLIC_ROUTE_SEO.chatgptReads);

// Rendered per request, so its scripts carry the nonce the middleware's policy names.
export const dynamic = "force-dynamic";

const SLUG = "can-chatgpt-read-my-website";
const OTHER = "/tools/website-not-showing-on-google";
const OTHER_LINE: CopyKey = "tools.readable.other";
/** ChatGPT's search reader, by OpenAI's own page on its bots; GPTBot is its training reader and decides nothing here. */
const SEARCH_READER = "OAI-SearchBot";
/** Enough of the page to see what a reader sees, and no copy of it. */
const TEXT_SHOWN = 1500;

async function check(site: SiteRead): Promise<Answer<Readable> | null> {
  if (!site.ok && site.problem === "read") return null;
  const rules = await rulesOf(site.url);
  const shut = !letsIn(rules, SEARCH_READER, site.url);
  const none = { url: site.url, found: [], pages: 0, text: "" };
  if (!site.ok && !rules.ok) return null;
  if (!site.ok) return { found: { ...none, state: shut ? "shut" : "closed" }, next: null };
  const root = notTheSite(site) ? null : parseMarkup(site.html);
  if (root === null) return null;
  if (shut) return { found: { ...none, state: "shut" }, next: "tools.readable.next.fix" };
  const text = linesOf(root).join("\n");
  if (tooFewWords(text)) return { found: { ...none, state: "empty" }, next: "tools.readable.next.fix" };
  const onHome = factsFound([site]);
  const more = await readMore(pagesFor(site, FACTS.filter((fact) => !onHome.some((each) => each.fact === fact))));
  const found = more.length === 0 ? onHome : factsFound([site, ...more]);
  return {
    found: { url: site.url, state: rules.ok ? "open" : "unread", found, pages: 1 + more.length, text: text.slice(0, TEXT_SHOWN) },
    // Rules nobody could read back no word that ChatGPT may read the site.
    ...(rules.ok ? { next: "tools.readable.next" } : {}),
  };
}

const FACT_ICON: Readonly<Record<Fact, LucideIcon>> = { sells: Building2, where: MapPin, contact: Phone, prices: Tag, hours: Clock };

const quoted = (words: string): string => `“${words}”`;

function fromWhere(url: string): string {
  const path = new URL(url).pathname;
  return path === "/" ? copy("tools.readable.from.home") : copy("tools.readable.from", { path });
}

/** The site gives a reader nothing to read: its rules shut ChatGPT out, or the page as served holds almost no words. */
function Stopped(p: { kind: "shut" | "empty"; site: string; host: string }): React.JSX.Element {
  return (
    <section aria-labelledby={RESULT_ID} className={`flex min-w-0 flex-col gap-4 ${BAND}`} data-testid="readable-result">
      <ResultHead heading={copy(`tools.readable.${p.kind}`, { site: p.site })} place={p.site} example={false} />
      <p className="alert alert-warning break-words">
        <TriangleAlert size={20} strokeWidth={1.75} aria-hidden />
        <span className="min-w-0 whitespace-pre-line wrap-anywhere">{copy(`tools.readable.${p.kind}.line`, { host: p.host })}</span>
      </p>
    </section>
  );
}

function Result(p: { found: Readable; example: boolean }): React.JSX.Element {
  const f = p.found;
  const site = pagePlace(f.url);
  const host = new URL(f.url).hostname;
  if (f.state === "closed") return <ReadProblem line={copy("tools.readable.closed", { site })} />;
  if (f.state === "shut" || f.state === "empty") return <Stopped kind={f.state} site={site} host={host} />;
  const missing = FACTS.filter((fact) => !f.found.some((each) => each.fact === fact));
  return (
    <section aria-labelledby={RESULT_ID} className={`flex min-w-0 flex-col gap-6 ${BAND}`} data-testid="readable-result">
      <div className="flex min-w-0 flex-col gap-2">
        <ResultHead heading={copy(f.state === "open" ? "tools.readable.open" : "tools.readable.unread.head", { site })} place={site} example={p.example} />
        {f.state === "open" ? <p>{copy(f.pages === 1 ? "tools.readable.open.one" : "tools.readable.open.many", { n: f.pages })}</p> : <p>{copy("tools.readable.unread", { host })}</p>}
        {missing.length === 0 ? <p>{copy("tools.readable.all")}</p> : null}
      </div>
      <div className="grid min-w-0 items-start gap-4 md:grid-cols-2">
        {f.found.length === 0 ? null : (
          <div className={`${CARD} ${missing.length === 0 ? "md:col-span-2" : ""}`}>
            <div className={BODY}>
              <h3 className="text-base font-semibold">{copy("tools.readable.found")}</h3>
              <ul className="list min-w-0">
                {f.found.map((each) => (
                  <Said key={each.fact} Icon={FACT_ICON[each.fact]} tone="success" name={copy(`tools.readable.${each.fact}`)} from={fromWhere(each.url)}>
                    <span data-example>{quoted(each.words)}</span>
                  </Said>
                ))}
              </ul>
            </div>
          </div>
        )}
        {missing.length === 0 ? null : (
          <div className={CARD}>
            <div className={BODY}>
              <h3 className="text-base font-semibold">{copy("tools.readable.missing")}</h3>
              <ul className="list min-w-0">
                {missing.map((fact) => (
                  <Said key={fact} Icon={FACT_ICON[fact]} name={copy(`tools.readable.${fact}`)}>
                    {copy(`tools.readable.${fact}.none`)}
                  </Said>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>
      <details className="collapse-arrow card-border bg-base-100 collapse min-w-0">
        <summary className="collapse-title flex items-center gap-3 font-semibold">
          <FileText size={20} strokeWidth={1.75} aria-hidden className="flex-none" />
          {copy("tools.readable.text")}
        </summary>
        <div className="collapse-content text-base-content/70 text-sm wrap-anywhere whitespace-pre-line" data-example>
          {f.text}
        </div>
      </details>
      <p className="text-base-content/70 text-sm">{copy("tools.readable.note")}</p>
      <OtherTool href={OTHER} line={OTHER_LINE} />
    </section>
  );
}

export default function CanChatgptReadPage(p: { searchParams: ToolQuery }): React.JSX.Element {
  return (
    <ToolPage slug={SLUG} query={p.searchParams} home example={EXAMPLE_READABLE} check={check} Result={Result}>
      {(["easy", "uses", "training"] as const).map((each) => (
        <Explained key={each} name={`tools.readable.${each}`}>
          <p className="whitespace-pre-line">{copy(`tools.readable.${each}.line`)}</p>
        </Explained>
      ))}
    </ToolPage>
  );
}
