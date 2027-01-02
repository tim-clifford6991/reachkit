// Invented states of the name screen, for the layout gate and the owner's eye. Never answered in production.
import { isExample } from "@/lib/free-page/example";
import type { NameChoice } from "./index";

const NAMES: readonly NameChoice[] = [
  { name: "harbourlanecafe.com", first: 23, later: 23 },
  { name: "harbourlanecafe.net", first: 26, later: 26 },
  { name: "harbourlanecafe-leeds.com", first: 23, later: 23 },
  { name: "harbourlanecafe.cafe", first: 15, later: 79 },
  { name: "the-harbour-lane-cafe-and-bakery-by-the-old-water-tower-leeds.com", first: 23, later: 23 },
];

export type NameState = { readonly names: readonly NameChoice[]; readonly chosen: string | null; readonly back: "free" | "taken" | null; readonly said: "limit" | "busy" | "unread" | null };

const STATES: Readonly<Record<string, NameState | "ended" | "paid" | "closed">> = {
  "example-names": { names: NAMES, chosen: null, back: null, said: null },
  "example-back": { names: NAMES, chosen: NAMES[3]!.name, back: "free", said: null },
  "example-taken": { names: NAMES, chosen: "harbourlane.com", back: "taken", said: null },
  "example-none": { names: [], chosen: null, back: null, said: null },
  "example-unread": { names: [], chosen: null, back: null, said: "unread" },
  "example-ended": "ended",
  "example-paid": "paid",
  "example-closed": "closed",
};

export const exampleStart = (id: string): (typeof STATES)[string] | undefined => (isExample(id) ? STATES[id] : undefined);
