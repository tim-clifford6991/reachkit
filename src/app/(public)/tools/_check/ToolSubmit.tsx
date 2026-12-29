// A tool's button while its answer is made. The form stays a plain GET, so it works with no script; a press only makes the button busy,
// so a second one can't take another of the visitor's tries.
"use client";

import type React from "react";
import { useEffect, useRef, useTransition } from "react";
import { ArrowRight } from "lucide-react";

/** Longer than the slowest answer: a visitor who stopped the page may press again. */
const BUSY_MS = 60_000;

export function ToolSubmit(p: { label: string }): React.JSX.Element {
  const button = useRef<HTMLButtonElement>(null);
  const [busy, start] = useTransition();
  useEffect(() => {
    const form = button.current?.form;
    // Over when the browser brings this page back; the answer is a page of its own.
    const pressed = () =>
      start(
        () =>
          new Promise<void>((done) => {
            window.addEventListener("pageshow", () => done(), { once: true });
            setTimeout(done, BUSY_MS);
          })
      );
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
