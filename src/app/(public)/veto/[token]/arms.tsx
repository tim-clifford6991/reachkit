// `/veto/{token}`'s shared arms: the split, the refusals and the done arm, drawn alike for a page and for a changed fact.
import type React from "react";
import Link from "next/link";
import { Check, CircleQuestionMark, CircleStop, Clock, Lock, MessageCircleWarning, type LucideIcon } from "lucide-react";
import { copy } from "@/lib/presentation/copy";
import { vetoLinkPath, type PreviewResult, type VetoPreview } from "@/lib/publish/publishable";

/**
 * What the token is bound to, or why it cannot be shown.
 * A read that failed or hung is `failed`: it says nothing about the link.
 */
/** A veto link, or the Monday mail's link to a page not written yet. */
export type Read =
  | { ok: true; preview: Omit<VetoPreview, "draftId"> }
  | Exclude<PreviewResult, { ok: true }>
  | { ok: false; reason: "written" };

/** The split, named once — the same two halves `/signin` draws. With no
 *  page to show (a refusal names none) the left half is the whole width. */
export const SPLIT = "grid grid-cols-1 lg:grid-cols-2";
export const SINGLE = "grid grid-cols-1";
export const HALF = "flex items-center justify-center px-4 py-12 sm:px-8 lg:px-18 lg:py-16";
/** The accent half: a tint carrying the screen's own ink, never opacity on a saturated ground. */
export const PANEL = `${HALF} bg-primary/10`;
/** The interaction half: the white of the board, not the page ground. */
export const FORM_HALF = `${HALF} bg-base-100`;
export const COLUMN = "flex w-full max-w-100 flex-col gap-5";
export const PANEL_COLUMN = "flex w-full max-w-lg flex-col gap-5";
export const EYEBROW = "flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-base-content/70";
/** The stopped arm's mark: a success-tinted square, as `R7-S5` draws it. */
export const CHIP = "grid size-12 flex-none place-items-center rounded-box";
export const CHIP_OK = `${CHIP} bg-success/10 text-success`;
/** A link that could not be spent is not good news: a neutral square. */
export const CHIP_QUIET = `${CHIP} bg-base-200 text-base-content/70`;
/** The window's two ends are dots, as the board draws them, not numbered steps. */
export const DOT = "";

/**
 * The heading and line for a link that cannot be spent; only a spent link
 * says "Stopped", because only there was something stopped. Total over `VetoRefusal` — a
 * refusal that grows another member fails to compile here rather than
 * falling through to a blank page.
 *
 * `expired` and `not_in_review` share a line. To the person holding the link
 * they are one fact — the moment to stop this page has passed — and the
 * difference between them is a fact about the page that this screen holds no
 * session to be told.
 */
export function refusal(reason: Exclude<Read, { ok: true }>["reason"]): { head: string; line: string; icon: LucideIcon } {
  switch (reason) {
    case "used":
      return { head: copy("publish.veto.used.head"), line: copy("publish.veto.alreadyUsed"), icon: CircleStop };
    case "expired":
    case "not_in_review":
      return { head: copy("publish.veto.closed.head"), line: copy("publish.veto.expired"), icon: Clock };
    case "written":
      return { head: copy("publish.veto.closed.head"), line: copy("publish.veto.written"), icon: Clock };
    case "unknown":
      return { head: copy("publish.veto.unknown.head"), line: copy("publish.veto.unknown"), icon: CircleQuestionMark };
    case "failed":
      return { head: copy("publish.veto.unread.head"), line: copy("publish.veto.unread"), icon: MessageCircleWarning };
  }
}

/** Where a reader who has stopped a page is sent to reach their plan.
 *  Written here rather than imported: the sign-in screen's own copy of it
 *  lives in a Client Component, and a server page reaching into one for a
 *  string would pull the client module into this route's graph. */
export const SIGN_IN_PATH = "/signin";

/**
 * The split: the interaction on the left, and — where there is a page to
 * show — that page on the accent half. A helper returning markup rather than
 * a component, so the two arms stay the only components this file draws.
 */
export function split(left: React.ReactNode, panel: React.ReactNode | null): React.JSX.Element {
  return (
    <div className={panel === null ? SINGLE : SPLIT}>
      <main className={FORM_HALF}>
        <div className={COLUMN}>{left}</div>
      </main>
      {panel}
    </div>
  );
}

/**
 * The accent half: the page itself in a daisyUI `mockup-browser`, from the
 * draft the token is bound to. A draft that carries none of the three gets no
 * half. The opening is quoted as plain text, never rendered: this page has no session.
 */
export function pagePanel(p: { domain: string | null; title: string | null; excerpt: string | null; stopped?: boolean; update?: boolean | undefined }): React.JSX.Element | null {
  if (p.domain === null && p.title === null && p.excerpt === null) return null;
  return (
    <aside className={PANEL} data-testid="veto-panel">
      <div className={PANEL_COLUMN}>
        <div className="mockup-browser bg-base-100 shadow-(--shadow-card)">
          <div className="mockup-browser-toolbar">
            {/* The address is clamped by the box that holds it, in the UI
                face: a site name can be any length. */}
            <div className="border-base-300 bg-base-100 flex w-full min-w-0 items-center gap-2 rounded-full border px-3 py-1 text-sm">
              <Lock size={16} strokeWidth={1.75} className="flex-none" aria-hidden />
              <span className="truncate">{p.domain ?? ""}</span>
            </div>
          </div>
          <div className="border-base-300 flex flex-col gap-2 border-t p-4">
            {p.stopped ? (
              <span className="badge badge-ghost gap-1 self-start">
                <CircleStop size={16} strokeWidth={1.75} aria-hidden />
                {copy(p.update ? "publish.veto.done.head" : "publish.veto.panel.stopped")}
              </span>
            ) : null}
            {/* The page as it will read, not a heading of this screen. */}
            {p.title === null ? null : <p className={`font-bold ${p.stopped ? "text-base-content/70" : ""}`} data-testid="veto-page-title">{p.title}</p>}
            {p.excerpt === null ? null : (
              <p className="text-base-content/70 text-sm" data-testid="veto-excerpt">
                {p.excerpt}
              </p>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}

/** The same link again; after a press it keeps the marker, so a stop that landed still reads as one. */
export const retryPath = (token: string, pressed: boolean): string => `${vetoLinkPath(token)}${pressed ? "?done=1" : ""}`;

/** The quiet way into the plan: a signed-out reader reaches it through `/signin`. */
export function signInLink(label?: string): React.JSX.Element {
  return (
    <Link href={SIGN_IN_PATH} className="btn btn-soft btn-primary min-h-11 self-start">
      {label ?? copy("publish.veto.calendar")}
    </Link>
  );
}

/**
 * The done arm, and the refusals that wear its shape.
 *
 * **The done arm is `R7-S5`**: a success mark, `Stopped` as the heading,
 * the line saying the page won't go live, what happens instead, and the
 * quiet control — beside the page that was stopped. It earns the success
 * tint: it answers something the reader has just done.
 *
 * **A refusal is a line, not a tinted block**: a link that was already used
 * or has expired is not a success, and warn is edge and ink, never a fill.
 * `unknown` and `expired` name no draft, so they draw no page beside them.
 */
export function Told(p: {
  head: string;
  message: string;
  /** The page the token was bound to — only a spent token has one. */
  page: { title: string | null; domain: string | null; excerpt: string | null } | null;
  /** The reader pressed the control and it worked. A refusal reaches this
   *  component with `confirmed` unset. */
  confirmed?: boolean;
  /** A refusal's neutral mark, where the board draws one. */
  icon?: LucideIcon;
  /** The line under Stopped; `null` where the message says it all. */
  line?: string | null;
  /** What was stopped is a new version, so the live page stays. */
  update?: boolean | undefined;
  /** The sign-in control's words, where the arm's subject never shows on This Week. */
  signIn?: string;
  /** Where a failed read is tried again. */
  retry?: string;
}): React.JSX.Element {
  const Icon = p.icon ?? null;
  return split(
    <>
      {p.confirmed ? (
        <>
          <span className={CHIP_OK} data-tone="ok" data-testid="veto-told">
            <Check size={20} strokeWidth={1.75} aria-hidden />
          </span>
          <div role="status" className="flex flex-col gap-2">
            <h1>{p.head}</h1>
            {p.line === null ? null : <p>{p.line ?? copy(p.update ? "publish.veto.done.line.update" : "publish.veto.done.line")}</p>}
          </div>
        </>
      ) : (
        // As in `Ask`: with no title in this column, the head is the screen's `<h1>`.
        <>
          {Icon === null ? null : (
            <span className={CHIP_QUIET} data-testid="veto-refused-chip">
              <Icon size={20} strokeWidth={1.75} aria-hidden />
            </span>
          )}
          <h1 className="text-xl">{p.head}</h1>
        </>
      )}
      <p data-testid="veto-message">
        {p.message}
      </p>
      {/* `/signin`, not the plan: this page takes no session, so a link into the app hit a wall. */}
      {p.retry === undefined ? (
        signInLink(p.signIn)
      ) : (
        <div className="flex flex-wrap gap-3">
          {/* A plain link: the page is asked for again, never served from the router's cache. */}
          <a href={p.retry} className="btn btn-primary min-h-11">
            {copy("chrome.error.app.retry")}
          </a>
          {signInLink(p.signIn)}
        </div>
      )}
    </>,
    p.page === null ? null : pagePanel({ stopped: p.confirmed === true, update: p.update, ...p.page })
  );
}
