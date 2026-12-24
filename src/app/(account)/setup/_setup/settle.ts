// A field still being typed when its step is left is settled by that press, as its own button would, so what is saved is what is on screen.
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { SetupState } from "@/lib/market/setup/state";
import type { BusinessDraft } from "./business";

/** What a step's save is built from. */
export interface Answers {
  readonly state: SetupState;
  readonly business: BusinessDraft;
}

/** One field's typed text, settled: how it changes the answers, or `null` where it was refused, which the field says itself. */
export type Settle = () => Promise<((now: Answers) => Answers) | null>;

export const Settlers = createContext<Set<Settle> | null>(null);

/** Hands the step's press this field's settle while the field is on screen. */
export function useSettle(settle: Settle): void {
  const settlers = useContext(Settlers);
  const latest = useRef(settle);
  useEffect(() => {
    latest.current = settle;
  });
  useEffect(() => {
    if (settlers === null) return;
    const each: Settle = () => latest.current();
    settlers.add(each);
    return () => {
      settlers.delete(each);
    };
  }, [settlers]);
}

/** Every field's settle in turn, each one's change kept whichever others are refused, so no typed text is lost. */
export async function settleAll(settlers: ReadonlySet<Settle>, from: Answers): Promise<{ now: Answers; refused: boolean }> {
  let now = from, refused = false;
  for (const settle of [...settlers]) {
    const change = await settle();
    if (change === null) refused = true;
    else now = change(now);
  }
  return { now, refused };
}

/** A refused field may sit in a closed section or off screen: once its refusal is drawn it is opened, brought into view and focused. */
export function useShowRefused(): () => void {
  const [refused, setRefused] = useState(0);
  useEffect(() => {
    if (refused === 0) return;
    const field = document.querySelector<HTMLElement>('[data-testid="setup-form"] [aria-invalid="true"]');
    const section = field?.closest("details");
    if (section) section.open = true;
    field?.scrollIntoView({ block: "center" });
    field?.focus();
  }, [refused]);
  return () => setRefused((n) => n + 1);
}

/** How long the server's reading of a changed address is awaited before the page is loaded afresh on the same step. */
const RELOAD_AFTER_MS = 6000;

/** After a changed address is saved, the server's reading of it is awaited: `waiting` until the page's address moves, in whatever form,
 *  and a refresh that never lands reloads the page, so no customer is held at a disabled step. */
export function useFreshReading(modelDomain: string | null): { waiting: boolean; awaitReading: () => void } {
  const router = useRouter();
  const [left, setLeft] = useState<{ domain: string | null } | null>(null);
  const waiting = left !== null && left.domain === modelDomain;
  useEffect(() => {
    if (!waiting) return;
    router.refresh();
    const timer = setTimeout(() => window.location.reload(), RELOAD_AFTER_MS);
    return () => clearTimeout(timer);
  }, [waiting, router]);
  return { waiting, awaitReading: () => setLeft({ domain: modelDomain }) };
}
