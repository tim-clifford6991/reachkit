// BUILD §4.4 — the one read the shell makes.
//
// The typed seam: `readShell`. The layout calls it for the whole frame; a page calls only the
// readers below for the facts it draws, because on a soft navigation the layout's cached result is
// not there and the frame's every read would run again. Behind both: the signed-in account's own
// rows (`store.ts`).
//
// **Which account.** The session's, through `_session/account.ts`. A request with no session never
// reaches the store: `readShell` asks `requireSetUpAccount()` first, which answers §4.3's refusal —
// back to `/signin`, saying nothing about whether an account or a payment exists — and a session
// whose account has not finished setup goes to `/setup` rather than being drawn with facts it has
// not stated yet.
//
// **`./store` is reached through `await import`**: it resolves `@/lib/db`,
// which parses the deployment's own bindings at module load.
//
// `React.cache` is what makes it one read per request even though the
// layout, the sidebar and the tab bar each ask: the layout asks once and
// passes the model down today, and a later screen that asks again gets the
// same object rather than a second query.
import { cache } from "react";
import type { LastPass } from "@/lib/scan/deep/pass-end";
import { requireSetUpAccount } from "../_session/account";
import { spare } from "../_session/demo";
import { assembleShell, publishNextOf, type PublishNext, type ShellModel, type WaitingPage } from "./model";
import { weeksMeasured, type WeekCount } from "./weeks";
import type { ShellSite } from "./store";

type Store = typeof import("./store");

/** One object per request, so every store reader's own `cache()` finds the same key. */
const shellSite = cache(async function shellSite(): Promise<ShellSite> {
  const account = await requireSetUpAccount();
  const { siteId, domain, timeZone, createdAt } = account;
  return { siteId, domain, timeZone, createdAt };
});

/** One frame fact, from only the store reads it needs. */
async function fact<T>(read: (store: Store, site: ShellSite) => T | Promise<T>): Promise<T> {
  const site = await shellSite();
  return read(await import("./store"), site);
}

export const readShell = cache(async function readShell(): Promise<ShellModel> {
  const shell = await fact(async (store, site) => assembleShell(await store.readShellFacts(site)));
  if (shell.publishing.next !== null || shell.publishing.because !== "homepage_waiting") return shell;
  const { userId } = await requireSetUpAccount();
  const lost = await import("@/lib/account/billing").then((billing) => billing.nameLost(userId)).catch(spare(false));
  return lost ? { ...shell, unsaid: true } : shell;
});

export const readHasLogo = cache(() => fact((store, site) => store.logoStored(site.domain)));

export const readZone = cache(() => fact((_, site) => site.timeZone));

export const readNextDueOn = cache(() => fact((store, site) => store.readDueOn(site)));

export const readWeeks = cache(() =>
  fact(async (store, site): Promise<WeekCount> => {
    const [lastWeek, firstDueOn] = await Promise.all([store.readLastWeek(site), store.readDueOn(site)]);
    return weeksMeasured({ lastWeek, week: store.weekOfService(site), firstDueOn });
  })
);

export const readLastPass = cache(() => fact((store, site): Promise<LastPass | null> => store.readPass(site)));

export const readPublishNext = cache(() =>
  fact(async (store, site): Promise<PublishNext> => publishNextOf(await store.readPublish(site)))
);

/** What a page in flight is timed by: the page waiting on the customer, else the next publish. */
export const readInFlight = cache(async () => {
  const [review, publishing, timeZone] = await Promise.all([
    fact((store, site): Promise<WaitingPage | null> => store.readReview(site)),
    readPublishNext(),
    readZone(),
  ]);
  return { review, publishing, timeZone };
});

export const readBlog = cache(() => fact((store, site): Promise<string | null> => store.readBlog(site)));
