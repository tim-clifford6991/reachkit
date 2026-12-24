// BUILD §4.7 — the change engine's one public entry.
//
// Three answers, read two ways (`declared.ts`), and their difference computed
// rather than recorded (`pending.ts`). ADR-030 is the decision both rest on: there is no pending-change record, and adding one is
// the mistake this module is shaped to prevent.
export type {
  ChangeKind,
  DeclaredAnswers,
  MeasuredAnswers,
  SaveDomainResult,
  Saved,
} from "./declared";
export {
  NoSuchSiteError,
  declaredAnswers,
  measuredAnswers,
  saveCategory,
  saveDomain,
  saveLocale,
  saveRivals,
} from "./declared";
export type { PendingChange } from "./pending";
export { pendingChanges } from "./pending";
