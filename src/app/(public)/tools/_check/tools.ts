// Every free tool, once: its address and its words. The index, the share picture, `llms.txt`, the script policy and the
// count all read it from here. A new tool is its tag in `TOOL_TAGS`, a row here, its card on the index, its head in
// `_seo/routes.ts` and a page that hands its one function to `ToolPage`.
import type { CopyKey } from "@/lib/presentation/copy";
import { TOOL_TAGS, type ToolSlug, type ToolTag } from "@/lib/analytics/ref";
import type { NotRead, SiteRead } from "./read";

type Problem = (NotRead | Extract<SiteRead, { ok: false }>)["problem"];

/** What a tool's field asks for, in words; the ticks are one key, set apart by middle dots. */
interface FieldWords {
  readonly label: CopyKey;
  readonly placeholder: CopyKey;
  readonly submit: CopyKey;
  readonly ticks: CopyKey;
  /** Why there is no answer; `{url}` is the address asked for. */
  readonly problem: Readonly<Record<Problem, CopyKey>>;
}

const ONE_PAGE: FieldWords = {
  label: "tools.field.label",
  placeholder: "tools.field.placeholder",
  submit: "tools.submit",
  ticks: "tools.micro",
  problem: {
    address: "tools.problem.address",
    limit: "tools.problem.limit",
    read: "tools.problem.read",
    robots: "tools.problem.robots",
  },
};

const ONE_SITE: FieldWords = {
  label: "tools.site.label",
  placeholder: "tools.site.placeholder",
  submit: "tools.site.submit",
  ticks: "tools.site.ticks",
  problem: {
    address: "tools.site.address",
    limit: "tools.problem.limit",
    read: "tools.site.unopened",
    // Each of these tools has an answer to a site that keeps our reader out.
    robots: "tools.site.unopened",
  },
};

interface ToolWords {
  readonly name: CopyKey;
  /** Under the name on the page itself. */
  readonly intro: CopyKey;
  /** On its index card, whose link reads `cta`. */
  readonly line: CopyKey;
  readonly cta: CopyKey;
  readonly field: FieldWords;
}

const WORDS: Readonly<Record<ToolSlug, ToolWords>> = {
  "website-not-showing-on-google": {
    name: "tools.listed.name",
    intro: "tools.listed.intro",
    line: "tools.listed.line",
    cta: "tools.listed.cta",
    field: { ...ONE_SITE, problem: { ...ONE_SITE.problem, read: "tools.listed.unopened" } },
  },
  "can-chatgpt-read-my-website": { name: "tools.readable.name", intro: "tools.readable.intro", line: "tools.readable.line", cta: "tools.readable.cta", field: ONE_SITE },
  "faq-generator": {
    name: "tools.faq.name",
    intro: "tools.faq.intro",
    line: "tools.faq.line",
    cta: "tools.faq.cta",
    field: { ...ONE_SITE, submit: "tools.faq.submit" },
  },
  "what-chatgpt-says-about-my-business": { name: "tools.says.name", intro: "tools.says.intro", line: "tools.says.line", cta: "tools.says.cta", field: { ...ONE_SITE, submit: "tools.says.submit" } },
  "on-page-check": { name: "tools.onpage.name", intro: "tools.onpage.intro", line: "tools.onpage.line", cta: "tools.onpage.cta", field: ONE_PAGE },
  "meta-preview": { name: "tools.meta.name", intro: "tools.meta.intro", line: "tools.meta.line", cta: "tools.meta.cta", field: ONE_PAGE },
};

export interface Tool extends ToolWords {
  readonly slug: ToolSlug;
  readonly path: string;
  readonly tag: ToolTag;
}

export function toolOf(slug: ToolSlug): Tool {
  return { slug, path: `/tools/${slug}`, tag: TOOL_TAGS[slug], ...WORDS[slug] };
}

export const TOOLS: readonly Tool[] = (Object.keys(WORDS) as ToolSlug[]).map(toolOf);
