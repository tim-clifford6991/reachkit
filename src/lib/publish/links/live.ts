// SPEC §7 *Publish is one idempotent call*: every address a page links is asked once as it goes out, and one that
// answered gone is unwrapped. Its words stay, since the customer approved them.
// Gone is 404 or 410 and nothing else: a timeout, a 403 or a 500 is about the asking, so the link stays `unchecked`.
// One bounded `GET` through `safeFetch`, which has no `HEAD`.
import { CROSS_LINKS } from "@/lib/config/constants";
import { HREF, linksOf, renderOf } from "@/lib/generate/rules/text";
import { urlKey } from "@/lib/generate/links/select";

export type LinkStatus = "live" | "gone" | "unchecked";

export interface CheckedLink {
  url: string;
  status: LinkStatus;
  /** The HTTP status the address answered with, where it answered. */
  http: number | null;
}

/** One link the check unwrapped. */
export interface RemovedLink {
  url: string;
  /** The words it stood on, which stay. */
  text: string;
}

/** What `drafts.meta.linkCheck` holds. */
export interface LinkCheckRecord {
  at: string;
  links: CheckedLink[];
  removed: RemovedLink[];
}

export type AskAddress = (url: string) => Promise<{ status: number | null }>;

const askOnce: AskAddress = async (url) => {
  const { safeFetch } = await import("@/lib/egress");
  const answer = await safeFetch(url, {
    timeoutMs: CROSS_LINKS.CHECK_TIMEOUT_MS,
    userAgent: "reachkit-verify",
    respectRobots: false,
  });
  return { status: answer.ok ? answer.status : (answer.status ?? null) };
};

function statusOf(http: number | null): LinkStatus {
  if (http === 404 || http === 410) return "gone";
  return http !== null && http >= 200 && http < 400 ? "live" : "unchecked";
}

/** Each distinct address asked once, a few at a time, in one budget; unreached is `unchecked`. Never throws. */
export async function checkLinks(urls: readonly string[], ask: AskAddress = askOnce): Promise<CheckedLink[]> {
  const distinct = new Map<string, string>();
  for (const url of urls) {
    const key = urlKey(url);
    if (key !== null && /^https?:\/\//i.test(url) && !distinct.has(key)) distinct.set(key, url);
  }
  const queue = [...distinct.values()];
  const out: CheckedLink[] = [];
  const until = Date.now() + CROSS_LINKS.CHECK_BUDGET_MS;
  const worker = async (): Promise<void> => {
    for (let url = queue.shift(); url !== undefined; url = queue.shift()) {
      let http: number | null = null;
      if (Date.now() < until) {
        try {
          http = (await ask(url)).status;
        } catch {
          http = null;
        }
      }
      out.push({ url, status: statusOf(http), http });
    }
  };
  await Promise.all(Array.from({ length: CROSS_LINKS.CHECK_CONCURRENCY }, worker));
  return out;
}

/** A link with its words, its title where it has one, or an address in angle brackets. */
const LINK_RE = new RegExp(String.raw`\[([^\]\n]*)\]\((${HREF})(?:[ \t]+"[^"\n]*")?\)|<(https?://[^\s<>]+)>`, "g");

/** The page with each gone link unwrapped to its words, and no other byte moved; `gone` is the set of `urlKey`s answered gone. */
export function withoutGoneLinks(markdown: string, gone: ReadonlySet<string>): { markdown: string; removed: RemovedLink[] } {
  const removed: RemovedLink[] = [];
  const unwrapped = markdown.replace(LINK_RE, (token: string, label: string | undefined, href: string | undefined, bare: string | undefined) => {
    const url = href ?? bare!, words = label ?? url;
    if (!gone.has(urlKey(url) ?? "")) return token;
    removed.push({ url, text: renderOf(words).trim() });
    return words;
  });
  return { markdown: unwrapped, removed };
}

/** The whole check for one page. Never throws: a check that could not run leaves the page as written. */
export async function checkPageLinks(a: {
  markdown: string;
  at: Date;
  ask?: AskAddress;
}): Promise<{ markdown: string; record: LinkCheckRecord }> {
  const links = await checkLinks(linksOf(a.markdown), a.ask);
  const gone = new Set(
    links.filter((link) => link.status === "gone").map((link) => urlKey(link.url)).filter((key): key is string => key !== null)
  );
  const cleaned = withoutGoneLinks(a.markdown, gone);
  return { markdown: cleaned.markdown, record: { at: a.at.toISOString(), links, removed: cleaned.removed } };
}
