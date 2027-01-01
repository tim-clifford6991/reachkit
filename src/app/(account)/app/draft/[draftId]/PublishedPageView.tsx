// SPEC §7 — the frame a page is read in on the customer's own screen: the browser bar and, in it, the article its readers get.
//
// **The frame carries their name and their address and no mark of ours**. daisyUI `mockup-browser`, which `docs/DESIGN.md`
// admits by name. What stands inside it is the hosted page's own article (`FramedArticle`); the editor's preview draws the
// text as it is typed, through the same serialiser (`pageBlocks`).
//
// **Nothing here scrolls the document sideways.** A table and a fence scroll inside their own boxes, and the frame is
// `min-w-0` at every level, so a long address or a wide table moves its own box and never the screen.
import type React from "react";
import { Clock, Lock } from "lucide-react";
import { labelledIn, parseMarkdown, type Block } from "@/lib/publish/render/markdown";
import { wholeFaq, withFaq, type FaqEntry } from "@/lib/publish/render/faq";
import type { DraftWords } from "./words";

/** The page's own address, as a browser bar shows it: the host and the path,
 *  with the scheme dropped. **The whole of it**, so the customer reads what
 *  a reader will read — `.num` keeps it in the mono face, and where it does
 *  not fit the bar the box scrolls (below) rather than the value being cut
 *  or broken. */
function addressOf(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname === "/" ? "" : parsed.pathname}`;
  } catch {
    return url;
  }
}

/** The frame's address bar: the lock, then the page's address. The editor's
 *  preview draws the same bar. */
export function AddressBar(p: { url: string }): React.JSX.Element {
  return (
    <div className="mockup-browser-toolbar min-w-0">
      {/* The address as a browser shows it, and not a link: there is
          nowhere to send a reviewer — the page is not live yet, and on a
          live page the record's own block is what offers the address. */}
      {/* `w-full`: `.input` is `width: clamp(3rem, 20rem, 100%)`, so left to
          itself the bar stays 320px wide and scrolls an address inside it
          on a 1280 screen with room to spare. A browser's bar is as wide
          as the browser. */}
      <span className="input min-w-0 w-full items-center">
        <Lock size={14} strokeWidth={1.75} className="shrink-0" aria-hidden />
        {/* **The box scrolls; the address is never rewritten to fit it.** An address is a value, and
            `src/ui/type.css` bans every break inside one — "a domain is a value and is never wrapped
            mid-word" — so `wrap-anywhere` here would be a no-op and `truncate` would be a value cut
            in half, which `tests/ui/layout/checks.ts` fails whether the box is allow-listed or not.
            The rule instead: the *box* changes, with an `overflow-x-auto` wrap. `AddressLine` and
            the scan's free-page row are the same two lines, and a real browser bar scrolls its
            address for the same reason. `tabIndex` because a scroller a mouse can reach and a
            keyboard cannot is an axe failure of its own (`scrollable-region-focusable`). */}
        <span
          className="num min-w-0 max-w-full overflow-x-auto"
          data-testid="published-view-address"
          tabIndex={0}
        >
          {addressOf(p.url)}
        </span>
      </span>
    </div>
  );
}

/** The body with its buyer questions where the hosted page draws them; the editor's preview draws the same. */
export function pageBlocks(bodyMd: string, faq: readonly FaqEntry[], words: DraftWords): Block[] {
  const sources = words["body.sources.heading"].toLowerCase();
  return withFaq(labelledIn(parseMarkdown(bodyMd), (key) => words[key]), wholeFaq(faq), {
    heading: words["body.faq.heading"],
    isSources: (heading) => heading.trim().toLowerCase() === sources,
  }).blocks;
}

/** The customer is at work here, so a link of the page opens beside it; one to a place on the page moves within it. */
function openBeside(event: React.MouseEvent): void {
  const link = (event.target as Element).closest("a");
  if (link === null || link.getAttribute("href")?.startsWith("#") === true) return;
  link.target = "_blank";
  link.rel = "noopener";
}

export function PublishedPageView(p: {
  /** The page's address, which the bar draws. */
  url: string;
  /** The line above the frame: what the frame is. A live page has none. */
  caption?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <section
      className="flex min-w-0 flex-col gap-2"
      data-testid="published-view"
    >
      {p.caption === undefined ? null : (
        <p
          className="flex items-center gap-1.5 text-sm text-base-content/70 wrap-anywhere"
          data-testid="published-view-lead"
        >
          <Clock size={16} strokeWidth={1.75} className="text-primary shrink-0" aria-hidden />
          {p.caption}
        </p>
      )}

      <div className="mockup-browser border-base-300 bg-base-200 min-w-0 border">
        <AddressBar url={p.url} />
        <div className="bg-base-100 min-w-0" data-testid="draft-body" onClick={openBeside}>
          {p.children}
        </div>
      </div>
    </section>
  );
}
