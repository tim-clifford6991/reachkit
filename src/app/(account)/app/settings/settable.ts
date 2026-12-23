// BUILD §4.7 — what Settings may do, as a closed list.

/** REQ-070 criterion 2's list. Each is an action, not a setting; each
 *  delegates to the module that owns the consequence (`actions.ts`). */
export const ACTIONS = [
  "invoices",
  "cancel",
  "resume",
  "sign_out",
  "export",
  "unpublish_all",
  "delete_account",
] as const;

export type ActionKey = (typeof ACTIONS)[number];
