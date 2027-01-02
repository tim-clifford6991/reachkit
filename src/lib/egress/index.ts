// BUILD §6.4 src/lib/egress/index.ts — the egress module's public surface: `safeFetch()` ·
// `resolvesInDns()` · `readRobots()`, and the types they produce — plus `nameserversOf()` and
// `nameInDns()`, the NS lookup beside `resolvesInDns`, and `publicRecordOf()`, the founder's own record as public DNS
// answers it. `policy.ts` stays internal: it is `safeFetch`'s decision, not a primitive callers
// compose.
export { safeFetch } from "./safe-fetch";
export type { SafeFetchOpts } from "./safe-fetch";
export { resolvesInDns } from "./dns";
export { nameInDns, nameserversOf } from "./nameservers";
export { publicRecordOf, type PublicRecord } from "./cname";
export { httpsRead } from "./https-read";
export { readRobots } from "./robots";
export type { FetchOutcome } from "./types";
