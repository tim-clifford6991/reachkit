// The pieces the tools and their index draw: a result's heading, a Google
// result, and a status badge. daisyUI classes in place.
import { Fragment } from "react";
import type React from "react";
import Link from "next/link";
import { Check, TriangleAlert, type LucideIcon } from "lucide-react";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { ExampleTag } from "../../_how/visuals";
import { Tile } from "../../_library/parts";
import type { PageTags } from "./tags";

export const RESULT_ID = "res";
const SLASH = "/";
const CALLOUT = "badge badge-sm shrink-0";

/** `https://host/path` as a reader names it: `host/path`. */
export function pagePlace(url: string): string {
  const u = new URL(url);
  return `${u.hostname}${u.pathname === "/" ? "" : u.pathname}`;
}

/** The page some words were found on, as its owner names it. */
export function fromWhere(url: string): string {
  const path = new URL(url).pathname;
  return path === "/" ? copy("tools.readable.from.home") : copy("tools.readable.from", { path });
}

export function Status(p: { fine: boolean }): React.JSX.Element {
  const Icon = p.fine ? Check : TriangleAlert;
  return (
    <span className={`badge badge-soft badge-sm shrink-0 gap-1 ${p.fine ? "badge-success" : "badge-warning"}`}>
      <Icon size={12} strokeWidth={2} aria-hidden />
      {copy(p.fine ? "tools.status.fine" : "tools.status.fix")}
    </span>
  );
}

/** One thing a tool looked at: its name and what was found there, in the page's own words. */
export interface ResultLine {
  readonly name: string;
  readonly line: string;
  readonly fine: boolean;
  readonly Icon: LucideIcon;
}

/** What a tool found, a row each, with an icon and a word; it holds no score. */
export function ResultList(p: { lines: readonly ResultLine[] }): React.JSX.Element {
  return (
    <ul className="list min-w-0">
      {p.lines.map((l) => (
        <li key={l.name} className="list-row min-w-0 items-start">
          <Tile Icon={l.Icon} tone={l.fine ? "success" : "warning"} />
          <span className="flex min-w-0 flex-col gap-1">
            <span className="font-semibold">{l.name}</span>
            <span className="text-base-content/70 text-sm break-words" data-example>{l.line}</span>
          </span>
          <Status fine={l.fine} />
        </li>
      ))}
    </ul>
  );
}

/** One thing said with an icon and a name, its words under it: a fact found, or what to do about a problem. */
export function Said(p: { Icon: LucideIcon; tone?: "success" | "warning" | "muted"; name: string; from?: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <li className="list-row min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start">
      <Tile Icon={p.Icon} tone={p.tone ?? "muted"} />
      <span className="flex min-w-0 flex-col gap-1">
        <span className="font-semibold wrap-anywhere">{p.name}</span>
        <span className="text-base-content/70 text-sm wrap-anywhere whitespace-pre-line">{p.children}</span>
        {p.from === undefined ? null : <span className="text-base-content/70 text-xs wrap-anywhere">{p.from}</span>}
      </span>
    </li>
  );
}

/** A tool's own text: a question or a task as its heading, and the answer. */
export function Explained(p: { name: CopyKey; children: React.ReactNode }): React.JSX.Element {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h2 className="text-2xl">{copy(p.name)}</h2>
      {p.children}
    </section>
  );
}

/** The one link from a tool to the other that answers the next worry. */
export function OtherTool(p: { href: string; line: CopyKey }): React.JSX.Element {
  return (
    <Link href={p.href} className="link link-primary inline-flex min-h-11 items-center self-start font-semibold">
      {copy(p.line)}
    </Link>
  );
}

/** The result's heading, with the page it read in mono, free to wrap after each slash. */
export function ResultHead(p: { heading: string; place: string; example: boolean }): React.JSX.Element {
  const at = p.heading.indexOf(p.place);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <h2 id={RESULT_ID} tabIndex={-1} className="min-w-0 scroll-mt-24 break-words outline-none">
        {at < 0 ? (
          p.heading
        ) : (
          <>
            {p.heading.slice(0, at)}
            <span className="font-mono wrap-anywhere">
              {p.place.split("/").map((part, i) => (
                <Fragment key={i}>
                  {i === 0 ? null : <>{SLASH}<wbr /></>}
                  {part}
                </Fragment>
              ))}
            </span>
            {p.heading.slice(at + p.place.length)}
          </>
        )}
      </h2>
      {p.example ? <ExampleTag /> : null}
    </div>
  );
}

/** A number pinned to the part of a drawing a line below explains. */
/** Primary by default; a mark on a check takes the check's tone. */
export function Callout(p: { n: number; fine?: boolean }): React.JSX.Element {
  const tone = p.fine === undefined ? "badge-primary" : p.fine ? "badge-success" : "badge-warning";
  return (
    <span className={`${CALLOUT} ${tone}`} aria-hidden>
      {p.n}
    </span>
  );
}

/** How the page reads in a Google result: its name, its place, its title and text. The checked page's words, never ReachKit's. */
export function GoogleResult(p: { tags: PageTags; numbered?: boolean }): React.JSX.Element {
  const t = p.tags;
  const u = new URL(t.url);
  const name = t.share["og:site_name"] || u.hostname;
  const crumbs = [u.hostname, ...u.pathname.split("/").filter((s) => s !== "")].join(" › ");
  return (
    <div className="rounded-box bg-base-100 border-base-300 flex min-w-0 flex-col gap-1 border p-3" data-example>
      <span className="flex min-w-0 items-center gap-2">
        <span className="avatar avatar-placeholder" aria-hidden>
          <div className="bg-base-300 size-6 rounded-full text-xs">{name.charAt(0).toUpperCase()}</div>
        </span>
        <span className="flex min-w-0 flex-col text-xs">
          <span className="break-words">{name}</span>
          <span className="text-base-content/70 break-all">{crumbs}</span>
        </span>
      </span>
      <span className="text-primary flex min-w-0 items-start gap-1 text-base break-words">
        {p.numbered === true ? <Callout n={1} /> : null}
        {t.title === "" ? copy("tools.preview.untitled") : t.title}
      </span>
      <span className="text-base-content/70 flex min-w-0 items-start gap-1 text-sm break-words">
        {p.numbered === true ? <Callout n={2} /> : null}
        {t.description === "" ? copy("tools.preview.undescribed") : t.description}
      </span>
    </div>
  );
}
