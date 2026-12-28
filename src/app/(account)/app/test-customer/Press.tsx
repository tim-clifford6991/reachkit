// The owner page's parts that need the browser: a press that shows it is working, the question before Delete, and a page kept fresh.
"use client";

import type React from "react";
import { useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import { DIALOG_BOX } from "../settings/frame";
import { deleteWalk } from "./actions";

const REFRESH_MS = 5_000;

/** Its form's submit: it spins and is disabled while pressed. */
export function PressButton(p: { label: string; tone?: "btn-error" }): React.JSX.Element {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={`btn ${p.tone ?? "btn-primary"} min-h-11 w-fit`} disabled={pending}>
      {pending ? <span className="loading loading-spinner loading-xs" aria-hidden /> : null}
      {p.label}
    </button>
  );
}

/** A form whose press can fail at Stripe: it says so in one line and stays, so the press can be made again. */
export function PressForm(p: { action: () => Promise<boolean>; failed: string; className: string; children: React.ReactNode }): React.JSX.Element {
  const [done, act] = useActionState(p.action, true);
  return (
    <form action={act} className={p.className}>
      {p.children}
      {done ? null : (
        <p role="alert" className="text-sm text-error">
          {p.failed}
        </p>
      )}
    </form>
  );
}

/** Reads the page again when its tab comes back into view, and every few seconds while something happens elsewhere. */
export function KeepFresh({ polls }: { polls: boolean }): null {
  const router = useRouter();
  useEffect(() => {
    const refresh = (): void => {
      if (!document.hidden) router.refresh();
    };
    document.addEventListener("visibilitychange", refresh);
    const timer = polls ? setInterval(refresh, REFRESH_MS) : undefined;
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      clearInterval(timer);
    };
  }, [router, polls]);
  return null;
}

/** Opens on Keep, so a stray Enter deletes nothing. */
export function DeleteDialog(p: { words: { open: string; title: string; line: string; keep: string; failed: string } }): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = (): void => dialog.current?.close();
  return (
    <>
      <button type="button" className="btn btn-outline btn-error min-h-11 w-fit" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        {p.words.open}
      </button>
      <dialog ref={dialog} className="modal" role="alertdialog" aria-labelledby="walk-delete-title" aria-describedby="walk-delete-line">
        <div className={DIALOG_BOX}>
          <h3 id="walk-delete-title" className="font-semibold">
            {p.words.title}
          </h3>
          <p id="walk-delete-line" className="text-sm">
            {p.words.line}
          </p>
          <PressForm action={deleteWalk} failed={p.words.failed} className="modal-action mt-0 flex-wrap">
            <button type="button" className="btn btn-soft min-h-11" onClick={close}>
              {p.words.keep}
            </button>
            <PressButton label={p.words.open} tone="btn-error" />
          </PressForm>
        </div>
        <button type="button" className="modal-backdrop" tabIndex={-1} aria-hidden="true" onClick={close} />
      </dialog>
    </>
  );
}
