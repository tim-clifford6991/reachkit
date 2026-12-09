// BUILD §4.4 — the one read the shell makes.
//
// The typed seam WO-154 calls `readShell`. The layout calls it for the
// whole frame; a page calls only the readers below for the facts it draws,
// because on a soft navigation the layout's cached result is not there and
// the frame's every read would run again. Behind both: the signed-in
// account's own rows (`store.ts`), or the fixture (`fixture.ts`) for the
// reserved fixture account and nothing else.
//
// **Which account.** The session's, through `_session/account.ts` (issue
// #169). A request with no session never reaches the store: `readShell`
// asks `requireSetUpAccount()` first, which answers §4.3's refusal — back
// to `/signin`, saying nothing about whether an account or a payment
// exists (REQ-020 c5) — and a session whose account has not finished setup
// goes to `/setup` rather than being drawn with facts it has not stated
// yet.
//
// **The fixture answers for the reserved fixture account and nothing
// else.** `example.com` is IANA-reserved and can never be a customer's
// domain (DECISIONS 2026-09-06: "`*.example.com` fixtures answer only for
// reserved names"), so "a real site never reaches the fixture" is a fact
// about the name rather than a flag someone has to remember to unset. The
// two are different branches of one `if`, and the branch a customer takes
// reads rows or reads nothing.
//
// **`./store` is reached through `await import`, and that is not style.**
// It resolves `@/lib/db`, which parses the deployment's own bindings at
// module load. The reserved fixture account's shell reaches no database at
// all, and a static import would make rendering it — in the layout
// conformance build, the presentation sweeps and `next build`'s own
// page-data collection — depend on bindings it never uses. The same reason
// `calendar/provider.ts` and `settings/provider.ts` defer theirs.
//
// `React.cache` is what makes it one read per request even though the
// layout, the sidebar and the tab bar each ask: the layout asks once and
// passes the model down today, and a later screen that asks again gets the
// same object rather than a second query.
import { cache } from "react";
import type { LastPass } from "@/lib/scan/deep/pass-end";
import { isReservedFixtureAccount, requireSetUpAccount } from "../_session/account";
import { assembleShell, publishNextOf, type PublishNext, type ShellModel, type WaitingPage } from "./model";
import { weeksMeasured, type WeekCount } from "./weeks";
import { FIXTURE_SHELL_FACTS } from "./fixture";
import type { ShellSite } from "./store";

type Store = typeof import("./store");

/** One object per request, so every store reader's own `cache()` finds the same key. */
const shellSite = cache(async function shellSite(): Promise<ShellSite | null> {
  const account = await requireSetUpAccount();
  if (isReservedFixtureAccount(account)) return null;
  const { siteId, domain, timeZone, mode, createdAt } = account;
  return { siteId, domain, timeZone, mode, createdAt };
});

/** One frame fact: the fixture's for the reserved fixture account, else only the store reads it needs. */
async function fact<T>(fixture: (shell: ShellModel) => T, read: (store: Store, site: ShellSite) => T | Promise<T>): Promise<T> {
  const site = await shellSite();
  return site === null ? fixture(assembleShell(FIXTURE_SHELL_FACTS)) : read(await import("./store"), site);
}

export const readShell = cache(function readShell(): Promise<ShellModel> {
  return fact((shell) => shell, async (store, site) => assembleShell(await store.readShellFacts(site)));
});

export const readZone = cache(() => fact((shell) => shell.timeZone, (_, site) => site.timeZone));

export const readNextDueOn = cache(() => fact((shell): Date => shell.nextDueOn, (store, site) => store.readDueOn(site)));

export const readWeeks = cache(() =>
  fact(
    (shell): WeekCount => shell.weeks,
    async (store, site) => {
      const [weeks, firstDueOn] = await Promise.all([store.readMeasuredWeeks(site), store.readDueOn(site)]);
      return weeksMeasured({ domain: site.domain, weeks, firstDueOn });
    }
  )
);

export const readLastPass = cache(() => fact((shell): LastPass | null => shell.pass, (store, site) => store.readPass(site)));

export const readPublishNext = cache(() =>
  fact((): PublishNext => publishNextOf(FIXTURE_SHELL_FACTS), async (store, site) => publishNextOf(await store.readPublish(site)))
);

/** What a page in flight is timed by: the page waiting on the customer, else the next publish. */
export const readInFlight = cache(async () => {
  const [review, publishing, timeZone] = await Promise.all([
    fact((shell): WaitingPage | null => shell.review, (store, site) => store.readReview(site)),
    readPublishNext(),
    readZone(),
  ]);
  return { review, publishing, timeZone };
});

export const readBlog = cache(() => fact((shell): string | null => shell.blog, (store, site) => store.readBlog(site)));
