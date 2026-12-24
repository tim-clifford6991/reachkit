// src/lib/account/lifecycle/index.ts — BUILD §4.7, §13, §14
//
// The lifecycle leaf's one door: the two irreversible actions, which the danger
// zone's Server Function runs once the words were typed, and the purge that is
// the only deleter in this schema.
export { deleteAccount } from "./delete-account";
export { unpublishEverything } from "./unpublish-all";
export { accountsDueForPurge, purgeAccount } from "./purge";
