// A tool's button while its answer is made. The form stays a plain GET, so it works with no script; a press only makes the button busy,
// so a second one can't take another of the visitor's tries.
"use client";

import type React from "react";
import { useEffect, useRef, useTransition } from "react";
import { ArrowRight } from "lucide-react";

/** The longest the server may work on one answer: after it none can come. */
const BUSY_MS = 300_000;

/** Whether the form leads to the page already open. The browser then only jumps to its `#` and asks for nothing. */
function isHere(form: HTMLFormElement): boolean {
  const to = new URL(form.action);
  to.search = new URLSearchParams([...new FormData(form)].map(([name, value]) => [name, String(value)])).toString();
  to.hash = "";
  return to.href === window.location.href.split("#")[0];
}

export function ToolSubmit(p: { label: string }): React.JSX.Element {
  const button = useRef<HTMLButtonElement>(null);
  const [busy, start] = useTransition();
  useEffect(() => {
    const form = button.current?.form;
    const pressed = (event: SubmitEvent) => {
      if (form && isHere(form)) {
        event.preventDefault();
        window.location.reload();
      }
      // Over when the browser brings this page back, or says the visitor stopped the load; the answer is a page of its own.
      start(
        () =>
          new Promise<void>((done) => {
            window.addEventListener("pageshow", () => done(), { once: true });
            (window as { navigation?: EventTarget }).navigation?.addEventListener("navigateerror", () => done(), { once: true });
            setTimeout(done, BUSY_MS);
          })
      );
    };
    form?.addEventListener("submit", pressed);
    return () => form?.removeEventListener("submit", pressed);
  }, []);
  return (
    <button ref={button} type="submit" className="btn btn-primary self-start active:scale-[.98]" disabled={busy} aria-busy={busy || undefined}>
      {p.label}
      {busy ? <span className="loading loading-spinner loading-xs" aria-hidden /> : <ArrowRight size={20} strokeWidth={1.75} aria-hidden />}
    </button>
  );
}
