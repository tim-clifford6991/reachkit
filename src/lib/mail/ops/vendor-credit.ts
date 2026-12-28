// The owner is told at once that a model or data vendor refused a paid call for lack of credit, once a vendor and day.
import { reportIncident, tellOnce } from "./incident";

/** Registered at boot behind a forwarder. Synchronous: a spending call never waits on a mail. */
export function vendorCreditSink(vendor: string): void {
  void tellOnce("vendor-credit", vendor, () => reportIncident({ occasion: "vendor-credit", vendor }));
}
