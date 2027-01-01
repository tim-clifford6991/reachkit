// SPEC §5 — the DNS record as its own step after setup, at `/setup/connect`.
//
// "The DNS record is its own step after setup, with *Do this later*; it stays reachable from
// Overview's needs-you and from Settings until the host is live.
//
// A server component that reads once and hands the model down. It sits
// under `(account)` and outside the `/app` shell, like `/setup` itself:
// this is still setup's last screen, not the app's first.
//
// **A founder with nothing to connect is sent on, not shown an empty
// screen.** `readConnect()` answers `null` for a site with no hosted
// destination, a host the record would not name exactly, and — the common
// one — a host that is already live. There is no arm of this screen that
// draws a record nobody needs.
//
// `src/middleware.ts` already governs `/setup/*`: a signed-out request is
// redirected to the sign-in prompt and a signed-in one is served.
import type React from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ConnectionKind } from "@/lib/google/connection";
import { copy } from "@/lib/presentation/copy";
import { GoogleCard } from "../../_google/Google";
import { readGoogle } from "../../_google/provider";
import { googleWords } from "../../_google/words";
import { SETTINGS_ANCHOR, SETTINGS_TAB_HREF } from "../../app/settings/tabs";
import { readConnect } from "../_setup/connect";
import { ConnectScreen } from "./ConnectScreen";
import { connectWords } from "../words";

/** /setup/connect's own `<title>`. Every named screen says which screen it is; the `(account)`
 * layout's fallback is the floor, not a name. */
export const metadata: Metadata = { title: copy("meta.app.setup.connect.title") };

export default async function ConnectPage(p: { searchParams: Promise<Partial<Record<ConnectionKind, string | string[]>>> }): Promise<React.JSX.Element> {
  const [model, answers] = await Promise.all([readConnect(), p.searchParams]);
  // The address went live while the founder was at Google: the answer is said on Settings' own line.
  if (model === null) {
    const kind = (["business_profile", "search_console"] as const).find((each) => typeof answers[each] === "string");
    redirect(kind === undefined ? "/app" : `${SETTINGS_TAB_HREF.market}?${kind}=${encodeURIComponent(String(answers[kind]))}#${SETTINGS_ANCHOR.market}`);
  }
  const google = await readGoogle("setup").catch(() => []);

  return <ConnectScreen hostname={model.hostname} record={model.record} added={model.added} publishTime={model.publishTime} pass={model.pass} freePage={model.freePage} google={google.length === 0 ? null : <GoogleCard models={google} words={googleWords()} />} words={connectWords()} />;
}
