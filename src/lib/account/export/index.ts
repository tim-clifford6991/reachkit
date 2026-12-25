// src/lib/account/export/index.ts — BUILD §4.7, §9, §13
//
// The export leaf's one door. The whole export promise sits behind it, and it takes no subscription state,
// account state or plan as a parameter — "always available" is a property of the interface, not a
// branch inside it.
export { exportEverything } from "./archive";
