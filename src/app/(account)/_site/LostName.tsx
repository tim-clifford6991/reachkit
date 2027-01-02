// The two answers to a name that could not be bought. Taking the money back ends the plan, so it is asked once more.
"use client";

import type React from "react";
import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { NameRows } from "@/app/(public)/website-setup/NameRows";
import { WriteTo } from "@/app/(public)/website-setup/WriteTo";
import { fill } from "@/lib/presentation/copy/fill";
import type { NameChoice } from "@/lib/site-start";
import { everythingBackAction, namesInsteadAction, takeNameAction } from "./actions";
import type { LostWords } from "./SiteProgress";

const WIDE = "min-h-11 max-sm:w-full";

/** `children`: what happened and what they can choose, until they have chosen. */
export function LostName({ price, words: w, children }: { price: string; words: LostWords; children: React.ReactNode }): React.JSX.Element {
  const id = useId(), router = useRouter(), dialog = useRef<HTMLDialogElement>(null);
  const [names, setNames] = useState<readonly NameChoice[] | "limit" | "unread" | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, startBusy] = useTransition();
  const list = Array.isArray(names) ? (names as readonly NameChoice[]) : [], choice = list.find(({ name }) => name === chosen);

  const look = (): void =>
    startBusy(async () => {
      setFailed(false);
      setNames(await namesInsteadAction().catch(() => "unread" as const));
    });
  const take = (shown: NameChoice): void =>
    startBusy(async () => {
      setFailed(false);
      const took = await takeNameAction(shown).catch(() => "failed" as const);
      if (took === "limit") return setNames("limit");
      // The card then draws what the record says now.
      router.refresh();
      if (took === "saved") return setDone(fill(w["overview.site.lost.another.saved"], { name: shown.name }));
      setFailed(true);
      // Gone or dearer since it was listed, so the list is read again.
      setChosen(null);
      setNames(await namesInsteadAction().catch(() => "unread" as const));
    });
  const giveBack = (): void =>
    startBusy(async () => {
      setFailed(false);
      const asked = await everythingBackAction().catch(() => false);
      dialog.current?.close();
      router.refresh();
      if (asked) setDone(fill(w["overview.site.lost.refund.asked"], { price }));
      else setFailed(true);
    });

  const spinner = busy ? <span className="loading loading-spinner loading-sm" aria-hidden /> : null;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {/* Always here, so the answer is announced. */}
      <p role="status" className={done === null ? "sr-only" : "font-semibold wrap-anywhere"}>{done}</p>
      {done === null ? children : null}
      {failed ? <p role="alert" className="text-sm text-error">{w["overview.site.lost.failed"]}</p> : null}
      {done !== null ? null : (
        <>
          {names === null ? null : typeof names === "string" ? (
            <p role="alert" className="text-sm">{w[`site.name.${names}`]}</p>
          ) : list.length === 0 ? (
            <p role="status" className="text-sm"><WriteTo line={w["overview.site.lost.another.none"]} address={w["chrome.footer.contact.address"]} /></p>
          ) : (
            <>
              <p className="text-sm">{w["overview.site.lost.another.line"]}</p>
              <NameRows names={list} label={w["overview.site.lost.another"]} chosen={chosen} onChoose={setChosen} words={w} />
              {choice === undefined ? null : <p id={`${id}-check`} className="text-sm wrap-anywhere">{fill(w["overview.site.lost.another.check"], { name: choice.name })}</p>}
            </>
          )}
          <div className="flex min-w-0 flex-wrap gap-2">
            {list.length === 0 ? (
              <button type="button" className={`btn btn-primary ${WIDE}`} disabled={busy} aria-busy={busy} onClick={look} data-testid="overview-site-another">
                {spinner}
                {w["overview.site.lost.another"]}
              </button>
            ) : (
              <button type="button" className={`btn btn-primary ${WIDE}`} disabled={busy || choice === undefined} aria-busy={busy} aria-describedby={choice && `${id}-check`} onClick={() => choice && take(choice)}>
                {spinner}
                {w["overview.site.lost.another.action"]}
              </button>
            )}
            <button type="button" className={`btn btn-outline ${WIDE}`} disabled={busy} aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
              {fill(w["overview.site.lost.refund"], { price })}
            </button>
          </div>
        </>
      )}
      <dialog ref={dialog} className="modal" aria-labelledby={`${id}-title`} aria-describedby={`${id}-ask`}>
        <div className="modal-box flex flex-col gap-4">
          <h2 id={`${id}-title`} className="text-lg font-bold">{fill(w["overview.site.lost.refund"], { price })}</h2>
          <p id={`${id}-ask`}>{w["overview.site.lost.refund.ask"]}</p>
          <div className="flex flex-wrap justify-end gap-2">
            {/* First, so a stray Enter keeps the plan. */}
            <button type="button" className={`btn btn-ghost ${WIDE}`} disabled={busy} onClick={() => dialog.current?.close()}>{w["overview.site.lost.refund.keep"]}</button>
            <button type="button" className={`btn btn-error ${WIDE}`} disabled={busy} aria-busy={busy} onClick={giveBack}>
              {spinner}
              {w["overview.site.lost.refund.action"]}
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
