// BUILD §6.5, §11 — the stopped-work module's public entry point.
export { stopCause, type WorkStop } from "./stop.ts";
export {
  stoppedWorkStatement,
  nextPublishStatement,
  type NextPublishOtherwise,
  type NextPublishCause,
} from "./statement.ts";
