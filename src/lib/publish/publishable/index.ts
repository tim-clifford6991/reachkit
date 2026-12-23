// BUILD §9 — the veto leaf's public face, a barrel only. `machine/guards.ts` imports `./rule` by file, since this barrel
// re-exports `veto.ts`, which imports `transition()`, and that would close a cycle (ADR-092).
export {
  isUnsuppressible,
  recordTold,
  tellingFor,
  toldCurrentPair,
  type Telling,
} from "./telling";
export {
  issueVetoLink,
  previewVetoLink,
  redeemVetoLink,
  vetoLinkPath,
  type PreviewResult,
  type VetoPreview,
} from "./veto";
