// Where Google sends a founder back. The session names the founder and the site, never the address, and the way back is one of
// the two places a connection starts from. The code and the state stay out of every log line and of the answer.
import { SETTINGS_ANCHOR, SETTINGS_TAB_HREF } from "@/app/(account)/app/settings/tabs";
import { currentAccount } from "@/lib/account/identity";
import { SIGNIN_PATH } from "@/lib/account/identity/addresses";
import { env } from "@/lib/config/env";
import { finishConnect, openFor, type ConnectionKind } from "@/lib/google/connection";
import { adapter } from "../../_adapter";

const SETTINGS = (kind: ConnectionKind, answer: string): string => `${SETTINGS_TAB_HREF.market}?${kind}=${answer}#${SETTINGS_ANCHOR.market}`;

const sendTo = (path: string): Response =>
  new Response(null, { status: 303, headers: { location: new URL(path, env.NEXT_PUBLIC_APP_URL).href, "cache-control": "no-store", "referrer-policy": "no-referrer" } });

export const GET = adapter("GET /api/google/callback", async (request: Request): Promise<Response> => {
  const account = await currentAccount(), site = account?.site ?? null;
  if (account === null) return sendTo(SIGNIN_PATH);
  if (site === null || site.user_id !== account.userId || !(openFor(account.email, "search_console") || openFor(account.email, "business_profile"))) return sendTo(SETTINGS("search_console", "failed"));
  const { from, kind, answer } = await finishConnect({ siteId: site.id, domain: site.domain ?? "", query: new URL(request.url).searchParams, now: new Date() });
  return sendTo(from === "setup" ? `/setup/connect?${kind}=${answer}` : SETTINGS(kind, answer));
});
