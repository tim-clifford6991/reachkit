// BUILD §9 — the closed map from `destinations.kind` to its adapter.
// Its own file (ADR-092), so the attempt and `index.ts` both import it one way.
import type { DestinationAdapter, DestinationKind } from "../types";
import { HOSTED_ADAPTER } from "./hosted";

/** The adapter for a kind, or `null`, which holds a page rather than sending it somewhere nobody chose. */
export function adapterFor(kind: DestinationKind): DestinationAdapter | null {
  return kind === "hosted" ? HOSTED_ADAPTER : null;
}
