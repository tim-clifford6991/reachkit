// A field still being typed when its step is left is settled by that press, as its own button would, so what is saved is what is on screen.
import { createContext, useContext, useEffect, useRef } from "react";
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

/** Every field's settle in turn; `null` once one is refused. */
export async function settleAll(settlers: ReadonlySet<Settle>, from: Answers): Promise<Answers | null> {
  let now = from;
  for (const settle of [...settlers]) {
    const change = await settle();
    if (change === null) return null;
    now = change(now);
  }
  return now;
}
