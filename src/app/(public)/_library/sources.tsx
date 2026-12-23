// Where the facts about another company were read, and when: a teardown's dated block, or a comparison's and an answer's one line.
import type React from "react";
import Link from "next/link";
import { hostOf } from "@/lib/host";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { longDate, type Source } from ".";
import { LIST } from "./parts";

const NEW_TAB = { target: "_blank", rel: "noopener" } as const;
const SOURCE_LINK = "link link-primary link-hover inline-flex min-h-11 items-center";
const LINE = "text-base-content/70 min-w-0 text-sm";
// Keys named once, so the copy sweep never reads a key attribute as a written sentence.
const CHECKED = "library.checked.sites" satisfies CopyKey;
const FROM = "library.from" satisfies CopyKey;
const own = (source: Source): boolean => source.href.startsWith("/");
const host = (source: Source): string => hostOf(source.href);

/** A teardown's sources: the dated line, then each source as "label (host)". */
export function Sources(p: { checked: string; sources: readonly Source[]; id?: string }): React.JSX.Element {
  return (
    <section aria-labelledby={p.id} className="text-base-content/70 flex min-w-0 scroll-mt-20 flex-col gap-2 text-sm" data-testid="library-sources">
      <p>{copy("library.checked", { date: longDate(p.checked) })}</p>
      {p.sources.length === 0 ? null : (
        <>
          <h2 id={p.id} className="text-base">
            {copy("library.sources")}
          </h2>
          <ul className={LIST}>
            {p.sources.map((source) => (
              <li key={source.href} className="break-words">
                {own(source) ? (
                  <Link href={source.href} className={SOURCE_LINK}>
                    {source.label}
                  </Link>
                ) : (
                  <a href={source.href} className={SOURCE_LINK} {...NEW_TAB}>
                    {copy("library.source", { label: source.label, host: new URL(source.href).hostname })}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** The other sites as links joined "a, b and c": a host alone on its site reads as the host, else every source there reads as its label. */
function Sites(p: { sources: readonly Source[] }): React.JSX.Element {
  const outside = p.sources.filter((source) => !own(source));
  const shared = (source: Source): boolean => outside.filter((other) => host(other) === host(source)).length > 1;
  const links = outside.map((source) =>
    shared(source) ? (
      <a key={source.href} href={source.href} className="link" {...NEW_TAB}>
        {source.label}
      </a>
    ) : (
      <a key={source.href} href={source.href} className="link font-mono break-all" {...NEW_TAB}>
        {host(source)}
      </a>
    )
  );
  const parts = new Intl.ListFormat("en-GB", { type: "conjunction" }).formatToParts(outside.map((_, i) => String(i)));
  return <>{parts.map((part, i) => (part.type === "element" ? links[Number(part.value)] : <span key={`and-${i}`}>{part.value}</span>))}</>;
}

/** One sentence whose `{sites}` slot is the linked sites. */
function SitesLine(p: { k: CopyKey; date?: string; sources: readonly Source[] }): React.JSX.Element {
  const [before = "", after = ""] = copy(p.k, { date: p.date === undefined ? "" : longDate(p.date), sites: "\u0000" }).split("\u0000");
  return (
    <p className={LINE}>
      {before}
      <Sites sources={p.sources} />
      {after}
    </p>
  );
}

/** A comparison's foot: the one date and the sites its facts were read on. */
export function CheckedLine(p: { checked: string; sources: readonly Source[] }): React.JSX.Element {
  return <SitesLine k={CHECKED} date={p.checked} sources={p.sources} />;
}

/** An answer's foot: the sites its facts came from, then ReachKit's own pages as links on one line. */
export function FactsFrom(p: { sources: readonly Source[] }): React.JSX.Element {
  const ours = p.sources.filter(own);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <SitesLine k={FROM} sources={p.sources} />
      {ours.length === 0 ? null : (
        <p className={LINE}>
          {ours.map((source, i) => (
            <span key={source.href}>
              {i === 0 ? null : " · "}
              <Link href={source.href} className="link">
                {source.label}
              </Link>
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
