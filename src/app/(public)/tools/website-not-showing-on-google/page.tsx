// What could keep a website off Google: read once off its home page and robots.txt, each thing named with its fix. Most
// sites have nothing wrong, so that answer is the main one, and it leads to the one search that shows whether Google lists them.
import type React from "react";
import type { Metadata } from "next";
import { ArrowUpRight, Eye, Globe, Link as LinkIcon, List, Search, Type, type LucideIcon } from "lucide-react";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { hostOf } from "@/lib/host";
import { PUBLIC_ROUTE_SEO } from "../../_seo/routes";
import { staticMetadata } from "../../_seo/metadata";
import { BAND, BODY, CARD } from "../../_library/parts";
import { EXAMPLE_LISTED } from "../_check/example";
import { Explained, OtherTool, pagePlace, ResultHead, ResultList, RESULT_ID, Said, type ResultLine } from "../_check/parts";
import type { SiteRead } from "../_check/read";
import { lacksSitemap, letsIn, notTheSite, rulesOf } from "../_check/site";
import { whatStopsGoogle, type Listed, type Stop } from "../_check/stops";
import { ReadProblem } from "../_check/ToolForm";
import { ToolPage, type Answer, type ToolQuery } from "../_check/ToolPage";

export const metadata: Metadata = staticMetadata(PUBLIC_ROUTE_SEO.notOnGoogle);

// Rendered per request, so its scripts carry the nonce the middleware's policy names.
export const dynamic = "force-dynamic";

const SLUG = "website-not-showing-on-google";
const OTHER = "/tools/can-chatgpt-read-my-website";
const OTHER_LINE: CopyKey = "tools.listed.other";
const NEW_TAB = "_blank";
const NEW_TAB_REL = "noopener noreferrer";
const BUILDERS = ["wordpress", "squarespace", "wix", "shopify"] as const;

async function check(site: SiteRead): Promise<Answer<Listed> | null> {
  if (!site.ok && site.problem === "read") return null;
  const rules = await rulesOf(site.url);
  if (!site.ok) {
    if (!rules.ok) return null;
    const stops: Stop[] = letsIn(rules, "Googlebot", site.url) ? [] : [{ kind: "rules" }];
    return { found: { url: site.url, closed: true, stops, words: 0, rulesUnread: false, noSitemap: false }, next: null };
  }
  const read = notTheSite(site) ? null : whatStopsGoogle(site, rules);
  if (read === null) return null;
  const noSitemap = await lacksSitemap(site, rules);
  const found = { url: site.url, closed: false, ...read, noSitemap };
  if (read.stops.length > 0) return { found, next: "tools.listed.next.fix" };
  // Rules nobody could read back no word that Google may read the site.
  return read.rulesUnread ? { found } : { found, next: "tools.listed.next" };
}

const STOP_ICON: Readonly<Record<Stop["kind"], LucideIcon>> = { rules: Eye, noindex: Search, canonical: LinkIcon, words: Type };

function fineRows(f: Listed, host: string): ResultLine[] {
  const stopped = new Set(f.stops.map((stop) => stop.kind));
  const row = (Icon: LucideIcon, name: CopyKey, line: string): ResultLine => ({ Icon, name: copy(name), line, fine: true });
  if (f.closed) return [];
  return [
    row(Globe, "tools.listed.opens", copy("tools.listed.opens.line")),
    ...(stopped.has("rules") || f.rulesUnread ? [] : [row(Eye, "tools.listed.read", copy("tools.listed.read.line"))]),
    ...(stopped.has("noindex") ? [] : [row(Search, "tools.listed.list", copy("tools.listed.list.line", { host }))]),
    ...(stopped.has("words") ? [] : [row(Type, "tools.listed.text", copy("tools.listed.text.line", { n: f.words }))]),
  ];
}

function Problem(p: { stop: Stop; host: string }): React.JSX.Element {
  const vars = { host: p.host, n: p.stop.kind === "words" ? p.stop.words : 0, address: p.stop.kind === "canonical" ? pagePlace(p.stop.address) : "" };
  return (
    <Said Icon={STOP_ICON[p.stop.kind]} tone="warning" name={copy(`tools.listed.${p.stop.kind}`, vars)}>
      {copy(`tools.listed.${p.stop.kind}.fix`, vars)}
    </Said>
  );
}

/** The one search that shows whether Google lists the site, and what each answer to it means. */
function LookForIt(p: { host: string; example: boolean; alone: boolean }): React.JSX.Element {
  const Heading = p.alone ? "h2" : "h3";
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <Heading className="text-xl font-semibold">{copy("tools.listed.look")}</Heading>
      <p>{copy("tools.listed.look.line")}</p>
      {p.example ? null : (
        <a
          href={`https://www.google.com/search?q=${encodeURIComponent(`site:${hostOf(p.host)}`)}`}
          target={NEW_TAB}
          rel={NEW_TAB_REL}
          className="btn btn-outline btn-primary h-auto min-h-11 self-start"
        >
          {copy("tools.listed.look.cta")}
          <ArrowUpRight size={20} strokeWidth={1.75} aria-hidden />
          <span className="sr-only">{copy("tools.listed.look.new")}</span>
        </a>
      )}
      <ul className="flex flex-col gap-2">
        {(["yes", "no"] as const).map((answer) => (
          <li key={answer}>
            <strong>{copy(`tools.listed.look.${answer}`)}</strong> {copy(`tools.listed.look.${answer}.line`)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Result(p: { found: Listed; example: boolean }): React.JSX.Element {
  const f = p.found;
  const site = pagePlace(f.url);
  const host = new URL(f.url).hostname;
  const n = f.stops.length;
  if (f.closed && n === 0) {
    return (
      <div className={`flex min-w-0 flex-col gap-6 ${BAND}`}>
        <ReadProblem line={copy("tools.listed.closed", { site })} />
        <LookForIt host={host} example={p.example} alone />
      </div>
    );
  }
  const fine = fineRows(f, host);
  return (
    <section aria-labelledby={RESULT_ID} className={`flex min-w-0 flex-col gap-6 ${BAND}`} data-testid="listed-result">
      <ResultHead heading={copy(n === 0 ? "tools.listed.clear" : n === 1 ? "tools.listed.one" : "tools.listed.many", { site, n })} place={site} example={p.example} />
      {n === 0 ? null : (
        <div className={CARD}>
          <ul className="list min-w-0">
            {f.stops.map((stop) => (
              <Problem key={stop.kind} stop={stop} host={host} />
            ))}
          </ul>
        </div>
      )}
      {fine.length === 0 && !f.rulesUnread ? null : (
        <div className={CARD}>
          <div className={BODY}>
            {n === 0 ? null : <h3 className="text-base font-semibold">{copy("tools.listed.fine")}</h3>}
            <ResultList lines={fine} />
            {f.rulesUnread ? (
              <ul className="list min-w-0">
                <Said Icon={Eye} name={copy("tools.listed.unread")}>
                  {copy("tools.listed.unread.line", { host })}
                </Said>
              </ul>
            ) : null}
          </div>
        </div>
      )}
      {f.noSitemap ? (
        <div className="flex min-w-0 flex-col gap-2">
          <h3 className="text-base font-semibold">{copy("tools.listed.worth")}</h3>
          <ul className="list min-w-0">
            <Said Icon={List} name={copy("tools.listed.sitemap")}>
              {copy("tools.listed.sitemap.fix")}
            </Said>
          </ul>
        </div>
      ) : null}
      {n === 0 ? <LookForIt host={host} example={p.example} alone={false} /> : null}
      <OtherTool href={OTHER} line={OTHER_LINE} />
    </section>
  );
}

export default function NotOnGooglePage(p: { searchParams: ToolQuery }): React.JSX.Element {
  return (
    <ToolPage slug={SLUG} query={p.searchParams} home example={EXAMPLE_LISTED} check={check} Result={Result}>
      <Explained name="tools.listed.how">
        <ul className="flex flex-col gap-2">
          {BUILDERS.map((builder) => (
            <li key={builder} className="whitespace-pre-line">
              <strong>{copy(`tools.listed.how.${builder}`)}</strong> {copy(`tools.listed.how.${builder}.line`)}
            </li>
          ))}
        </ul>
      </Explained>
      <Explained name="tools.listed.far">
        <p className="whitespace-pre-line">{copy("tools.listed.far.line")}</p>
      </Explained>
      <Explained name="tools.listed.long">
        <p>{copy("tools.listed.long.line")}</p>
      </Explained>
    </ToolPage>
  );
}
