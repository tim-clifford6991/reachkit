// The owner-facing mail occasions: §6.5's ceilings and §11's switch.
export {
  ledgerUnreadableSink,
  reportKillSwitchEngaged,
  sendOpsAlert,
  spendAlertSink,
} from "./spend-ceiling";
// The owner's incident alert: a job failed or was dead-lettered, or a deploy refused to boot.
export { vendorCreditSink } from "./vendor-credit";
export { claimOwnerMail, errorNameOf, EVER, releaseOwnerMail, reportIncident, tellOnce } from "./incident";
