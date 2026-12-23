// BUILD §4.2 — the feature's one import for everything outside `src/lib/mail/leads/**`.

export { captureLead } from "./capture";
export { deliverFirstPage, dueFirstPageDeliveries } from "./giveaway";
export { applyOptOutToken } from "./optout";
export { handleMailWebhook } from "./bounce";
