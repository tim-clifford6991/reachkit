// Google's sign-in for a founder's own account: the address they are sent to, and the code they return with exchanged.
// Each consent asks for the one permission of its kind and never for another: a restricted one would need a yearly security audit.
// No code, token or body is logged, thrown or returned but the refresh token itself, to the one caller that seals it.
import { createHash } from "node:crypto";
import { safeFetch } from "@/lib/egress";
import { json, OPTS, TOKEN_URL, type GscSend } from "./index";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
/** The one permission each kind of connection asks for. Google offers no read-only one for a Business Profile. */
export const SCOPE = { search_console: "https://www.googleapis.com/auth/webmasters.readonly", business_profile: "https://www.googleapis.com/auth/business.manage" } as const;
export type ConnectionKind = keyof typeof SCOPE;
const FORM = { ...OPTS, method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" } } as const;

export interface SignInClient {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

/** Google's consent screen. The account is asked for each time, so a founder can choose another one. */
export function signInUrl(a: { kind: ConnectionKind; client: SignInClient; state: string; verifier: string }): string {
  return `${AUTH_URL}?${new URLSearchParams({
    client_id: a.client.clientId,
    redirect_uri: a.client.redirectUri,
    response_type: "code",
    scope: SCOPE[a.kind],
    access_type: "offline",
    prompt: "consent select_account",
    state: a.state,
    code_challenge: createHash("sha256").update(a.verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString()}`;
}

/** The refresh token the code stands for; `declined` where the founder left the permission unticked, `null` where Google gave none. */
export async function exchangeCode(a: { kind: ConnectionKind; client: SignInClient; code: string; verifier: string }, send: GscSend = safeFetch): Promise<{ refreshToken: string } | "declined" | null> {
  const outcome = await send(TOKEN_URL, {
    ...FORM,
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: a.code,
      code_verifier: a.verifier,
      client_id: a.client.clientId,
      client_secret: a.client.clientSecret,
      redirect_uri: a.client.redirectUri,
    }).toString(),
  }).catch(() => null);
  const body = outcome === null ? null : (json(outcome) as { refresh_token?: unknown; scope?: unknown } | null);
  if (typeof body?.scope !== "string") return null;
  if (!body.scope.split(" ").includes(SCOPE[a.kind])) return "declined";
  return typeof body.refresh_token === "string" ? { refreshToken: body.refresh_token } : null;
}

/** Ends the grant at Google, and with it every permission that Google account ever gave this project. */
export async function revokeGrant(refreshToken: string, send: GscSend = safeFetch): Promise<void> {
  await send(REVOKE_URL, { ...FORM, body: new URLSearchParams({ token: refreshToken }).toString() }).catch(() => null);
}
