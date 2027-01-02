// The page every free tool is: the field, the example until an address is typed, the answer, the tool's own text, the one
// closing. A tool hands in one function from the page as served to its answer.
import type React from "react";
import { headers } from "next/headers";
import type { ToolSlug } from "@/lib/analytics/ref";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { checkedDomain, LibraryPage, Trail } from "../../_library/parts";
import { countUse } from "./count";
import { readPage, type SiteRead } from "./read";
import { pagePlace } from "./parts";
import { ToolClose } from "./ToolClose";
import { ReadProblem, ToolForm } from "./ToolForm";
import { toolOf, type Tool } from "./tools";

export type ToolQuery = Promise<{ url?: string | string[] }>;

export interface Answer<T> {
  readonly found: T;
  /** The closing's line for this answer. Left out, the closing has none, where the answer can't back one; `null` draws no closing, where the next step would fail on this site too. */
  readonly next?: CopyKey | null;
  /** The tool had no answer to give, so it is no use to count. */
  readonly unused?: true;
}

interface ToolPageProps<T> {
  readonly slug: ToolSlug;
  readonly query: ToolQuery;
  /** The tool is about a website, so whatever address is typed, its home page is read. */
  readonly home?: true;
  readonly example: T;
  /** `null` where the read gives this tool nothing to say: the visitor is told why instead. */
  readonly check: (site: SiteRead) => Answer<T> | null | Promise<Answer<T> | null>;
  readonly Result: (p: { found: T; example: boolean }) => React.JSX.Element;
  /** The tool's own text, between its answer and the closing. */
  readonly children?: React.ReactNode;
  /** What the page holds only until an address is typed, so nothing stands between an answer and the closing. */
  readonly before?: React.ReactNode;
}

/** Where everything stands on a tool's page. */
export function ToolFrame(p: { tool: Tool; form: React.ReactNode; result: React.ReactNode; children: React.ReactNode }): React.JSX.Element {
  return (
    <LibraryPage
      testId={p.tool.slug}
      trail={<Trail label={copy("compare.item.trail")} href="/tools" index={copy("tools.eyebrow")} here={copy(p.tool.name)} />}
      title={copy(p.tool.name)}
      lead={<p className="text-lg">{copy(p.tool.intro)}</p>}
      aside={p.form}
    >
      {p.result}
      <div className="flex min-w-0 flex-col gap-10 pt-6">{p.children}</div>
    </LibraryPage>
  );
}

export async function ToolPage<T>(p: ToolPageProps<T>): Promise<React.JSX.Element> {
  const tool = toolOf(p.slug);
  const { url } = await p.query;
  const value = typeof url === "string" ? url : "";

  let result = <p.Result found={p.example} example />;
  let close: React.JSX.Element | null = <ToolClose tool={tool.tag} />;
  if (value !== "") {
    const requestHeaders = await headers();
    const read = await readPage(value, requestHeaders, p.home);
    const asked: SiteRead | null = read.ok || "url" in read ? read : null;
    const answer = asked === null ? null : await p.check(asked);
    const site = checkedDomain(value);
    if (answer !== null) {
      if (answer.unused !== true) countUse(tool.tag, requestHeaders);
      result = <p.Result found={answer.found} example={false} />;
      close = answer.next === null ? null : <ToolClose tool={tool.tag} site={site} {...(answer.next === undefined ? {} : { line: answer.next })} />;
    } else {
      const problem = read.ok ? "read" : read.problem;
      result = <ReadProblem line={copy(tool.field.problem[problem], asked === null ? {} : { url: asked.url, site: pagePlace(asked.url) })} />;
      close = problem === "limit" ? <ToolClose tool={tool.tag} site={site} /> : null;
    }
  }

  return (
    <ToolFrame tool={tool} form={<ToolForm value={value} words={tool.field} />} result={result}>
      {p.children}
      {value === "" ? p.before : null}
      {close}
    </ToolFrame>
  );
}
