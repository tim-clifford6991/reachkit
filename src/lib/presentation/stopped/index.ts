// BUILD §6.5, §11 — the stopped-work module's public entry point.
export { stopCause, type WorkStop } from "./stop.ts";
export { HELD_COPY_KEY, SITE_HOLDS, type PageHold, type SiteHold } from "./holds.ts";
export { stoppedWorkStatement, nextPublishStatement, type NextPublish } from "./statement.ts";
