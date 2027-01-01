/** What a stored report says of the one correction it could take; every new one is `none`. */
export type CorrectionState = "none" | "running" | "failed_once" | "running_retry" | "used" | "exhausted";
