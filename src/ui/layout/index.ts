// BUILD §2 — the layout module's one public entry.
// src/ui/layout/index.ts
//
// Barrel for the layout module. Exports exactly the five names this module's interface declares —
// nothing else.
export type { Band, Arm } from "./bands";
export { Surface } from "./Surface";
