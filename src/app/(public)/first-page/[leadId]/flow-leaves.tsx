// The free page's live parts: the wait's own question, the reader's clock, the person's key and the locked menu. No copy key here.
"use client";

import type React from "react";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Calendar, Circle, CircleCheck, FileText, House, Lock, Settings, type LucideIcon } from "lucide-react";
import { stepsAt, usePaced, type StepAt } from "@/app/_poll/paced";
import { useRefreshWhenMoved } from "@/app/_poll/useRefreshWhenMoved";
import { fill } from "@/lib/presentation/copy/fill";
import { StartButton } from "../../scan/[domain]/_modules/offer-bar";
import { startFreePage } from "../actions";

const never = () => () => undefined;
/** An invented page has nothing to ask about. */
const EXAMPLE = "example";
const POLL_MS = 2500;
const EASE_AFTER_MS = 120_000;
/** An hour: past it the mail brings the page. */
const POLL_FOR_MS = 3_600_000;

/** `{time}` on the reader's clock; the server's own until the browser runs. */
export function Timed(p: { text: string; iso: string; served: string }): string {
  const here = useSyncExternalStore(never, () => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(Date.parse(p.iso)), () => p.served);
  return fill(p.text, { time: here });
}

const waitKey = (leadId: string) => `free-page-wait-${leadId}`;
const ownKey = (leadId: string) => `free-page-own-${leadId}`;

/** What the person who gave the address holds of it, and no one else is sent. */
export interface Own {
  readonly own: string;
  readonly email: string;
  readonly short: string;
  /** The email step again, for the same website. */
  readonly again: string;
}
export interface Mine {
  readonly leadId: string;
  readonly served: Own | null;
}

/** Keeps the person's key in this browser session and takes it off the address, so a copied link never carries it. */
function useKept(p: Mine): void {
  const held = p.served === null ? null : JSON.stringify(p.served);
  useEffect(() => {
    if (held === null) return;
    sessionStorage.setItem(ownKey(p.leadId), held);
    const url = new URL(window.location.href);
    url.searchParams.delete("m");
    window.history.replaceState(window.history.state, "", url);
  }, [p.leadId, held]);
}

/** Asks until something moved, less often after two minutes; after a while the line says it takes longer. */
export function Waiting(p: { mine: Mine; at: string; slowFrom: number; usual: React.ReactNode; slow: string }): React.JSX.Element {
  const { leadId } = p.mine;
  const [from] = useState(() => (leadId === EXAMPLE ? -POLL_FOR_MS : Date.now()));
  useKept(p.mine);
  useRefreshWhenMoved({ url: `/api/first-page/${leadId}`, everyMs: POLL_MS, field: "at", waiting: p.at, untilMs: from + POLL_FOR_MS, easeMs: from + EASE_AFTER_MS });
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    sessionStorage.setItem(waitKey(leadId), "1");
    const timer = setTimeout(() => setSlow(true), Math.max(0, p.slowFrom - Date.now()));
    return () => clearTimeout(timer);
  }, [leadId, p.slowFrom]);
  return <>{slow ? p.slow : p.usual}</>;
}

/** One stage: what it says while it runs, and once it is done. */
export interface Row {
  readonly now: string;
  readonly then: string;
  readonly at: StepAt;
}

function StageIcon(p: { at: Row["at"] }): React.JSX.Element {
  if (p.at === "now") return <span className="loading loading-spinner loading-sm text-primary mt-0.5 shrink-0" aria-hidden />;
  const Icon = p.at === "done" ? CircleCheck : Circle;
  return <Icon size={20} strokeWidth={1.75} aria-hidden className={`mt-0.5 shrink-0 ${p.at === "done" ? "text-success" : "text-base-content/70"}`} />;
}

/** The stages, ticked one at a time in their order. */
export function Stages(p: { rows: readonly Row[]; words: Readonly<Record<Row["at"], string>> }): React.JSX.Element {
  const steps = p.rows.map((row) => row.at);
  const shown = stepsAt(steps, usePaced(steps.filter((at) => at === "done").length));
  return (
    <>
      {p.rows.map((row, i) => {
        const at = shown[i]!;
        return (
          <li key={i} className="flex min-w-0 items-start gap-3">
            <StageIcon at={at} />
            <span className={`min-w-0 flex-1 ${at === "now" ? "font-semibold" : ""}`}>{at === "done" ? row.then : row.now}</span>
            <span className="text-base-content/70 shrink-0 text-sm">{p.words[at]}</span>
          </li>
        );
      })}
    </>
  );
}

/** After a wait the page's heading takes the focus, so it is read out. */
export function Opened(p: { mine: Mine; heading: string }): null {
  useKept(p.mine);
  const { leadId } = p.mine;
  useEffect(() => {
    if (sessionStorage.getItem(waitKey(leadId)) === null) return;
    sessionStorage.removeItem(waitKey(leadId));
    document.getElementById(p.heading)?.focus();
  }, [leadId, p.heading]);
  return null;
}

/** On a question between the form and the page. */
export function Kept(p: { mine: Mine }): null {
  useKept(p.mine);
  return null;
}

/** What this browser session holds; the server's where it was just given. */
function useOwn(p: Mine): Own | null {
  const held = useSyncExternalStore(never, () => sessionStorage.getItem(ownKey(p.leadId)), () => null);
  if (p.served !== null) return p.served;
  return held === null ? null : (JSON.parse(held) as Own);
}

/** One Start. A page the browser brings back from Stripe is drawn again, so no button stays busy. */
export function Start(p: { mine: Mine; label: string; id?: string }): React.JSX.Element {
  const own = useOwn(p.mine);
  useEffect(() => {
    const back = (event: PageTransitionEvent) => event.persisted && window.location.reload();
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, []);
  return (
    <form action={startFreePage.bind(null, p.mine.leadId)}>
      <input type="hidden" name="m" value={own?.own ?? ""} />
      <StartButton label={p.label} className="h-auto min-h-12 py-2 whitespace-normal" submit />
    </form>
  );
}

/** Drawn only for the person whose address it is; `plain` is anyone else's. */
export function Account(p: { mine: Mine; text: string; whole?: true; plain?: string }): string | null {
  const own = useOwn(p.mine);
  return own === null ? (p.plain ?? null) : fill(p.text, { email: p.whole ? own.email : own.short });
}

/** The email step again: for the same website where this is the person who gave the address, else from the start or not at all. */
export function AnotherEmail(p: { mine: Mine; label: string; className: string; plain?: string }): React.JSX.Element | null {
  const href = useOwn(p.mine)?.again ?? p.plain;
  return href === undefined ? null : <Link href={href} className={p.className}>{p.label}</Link>;
}

export interface LockedItem {
  readonly id: "overview" | "calendar" | "settings";
  readonly name: string;
  readonly label: string;
  readonly title: string;
  readonly line: string;
}
const ICON: Readonly<Record<LockedItem["id"], LucideIcon>> = { overview: House, calendar: Calendar, settings: Settings };

/** The app's own menu before the start: this page open, the rest locked, each saying what it holds. */
export function LockedMenu(p: { name: string; here: string; back: string; items: readonly LockedItem[]; start: React.ReactNode }): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null);
  const [shown, setShown] = useState<LockedItem | null>(null);
  const open = (item: LockedItem) => {
    setShown(item);
    dialog.current?.showModal();
  };
  return (
    <>
      <nav aria-label={p.name} className="hidden lg:block">
        <ul className="menu w-full gap-1 p-0">
          <li>
            <a href="#page" aria-current="page" className="bg-primary/10 text-primary min-h-11 content-center items-center font-semibold">
              <FileText size={20} strokeWidth={1.75} aria-hidden />
              {p.here}
            </a>
          </li>
          {p.items.map((item) => {
            const Icon = ICON[item.id];
            return (
              <li key={item.id}>
                <button type="button" aria-label={item.label} aria-haspopup="dialog" className="min-h-11 content-center items-center" onClick={() => open(item)}>
                  <Icon size={20} strokeWidth={1.75} aria-hidden />
                  <span className="truncate">{item.name}</span>
                  <Lock size={16} strokeWidth={1.75} aria-hidden className="ms-auto" />
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
      <nav aria-label={p.name} className="dock dock-sm rounded-box border-base-300 bg-base-100/90 inset-x-3 bottom-3 w-auto border shadow-sm backdrop-blur-md lg:hidden">
        <a href="#page" aria-current="page" className="dock-active text-primary">
          <FileText size={20} strokeWidth={1.75} aria-hidden />
          <span className="dock-label truncate text-(length:--t-eyebrow)">{p.here}</span>
        </a>
        {p.items.map((item) => (
          <button key={item.id} type="button" aria-label={item.label} aria-haspopup="dialog" onClick={() => open(item)}>
            <Lock size={20} strokeWidth={1.75} aria-hidden />
            <span className="dock-label truncate text-(length:--t-eyebrow)">{item.name}</span>
          </button>
        ))}
      </nav>
      {/* The browser gives the focus back to the item that opened it. */}
      <dialog ref={dialog} className="modal modal-bottom sm:modal-middle" aria-labelledby="locked-title">
        <div className="modal-box flex flex-col gap-4">
          <h2 id="locked-title" className="text-xl font-bold">{shown?.title}</h2>
          <p>{shown?.line}</p>
          {p.start}
          <form method="dialog">
            <button type="submit" className="btn btn-ghost btn-block">{p.back}</button>
          </form>
        </div>
      </dialog>
    </>
  );
}
