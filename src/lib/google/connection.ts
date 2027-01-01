// SPEC §5 *Google connections*: a founder's own connections, from the press to the weekly reading. One row a site and kind.
// The refresh token is sealed, held only while connected, and leaves this file only for Google; no line here logs one.
// Closed (its kind's setting absent) nothing is offered or read, but for the one account Google's review uses; access already held
// is still shown, and can be ended.
import { createHash, randomBytes } from "node:crypto";
import { GOOGLE_CONNECTION, SEARCH_READING_WINDOW_D } from "@/lib/config/constants";
import { env } from "@/lib/config/env";
import { isRotating, macFor } from "@/lib/crypto/keys";
import { sealer } from "@/lib/crypto/seal";
import { dbAdmin, type Json, type Tables, type TablesUpdate } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import { hostOf } from "@/lib/host";
import { normalised } from "@/lib/measure/page-reading";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { profileClient } from "@/lib/vendors/gbp";
import { gscClient, type GscAccess, type GscRefusal, type GscSend } from "@/lib/vendors/gsc";
import { exchangeCode, revokeGrant, signInUrl, type ConnectionKind, type SignInClient } from "@/lib/vendors/gsc/signin";
import { profileEntries, propertyEntries, type Entries, type Entry } from "./entries";

const CALLBACK_PATH = "/api/google/callback";
const tokens = sealer("google-connection-token", (operation) => new Error(`could not ${operation} a Google connection.`));

export type { ConnectionKind };
/** The two places a founder connects from, and the only two they are sent back to. */
export type ConnectPlace = "setup" | "settings";
export type ConnectAnswer = "connected" | "no-match" | "empty" | "declined" | "failed";

/** A search Google showed the website for in the window, and the best place it held there. */
export interface ShownSearch {
  query: string;
  impressions: number;
  position: number;
}

const HELD = "state, sealed, properties, connected_at, checked_at, read_at, reading";
type Row = Pick<Tables<"google_connections">, "state" | "sealed" | "properties" | "connected_at" | "checked_at" | "read_at" | "reading">;

/** What a screen may know of a connection: never its token. */
export type ConnectionStanding = Pick<Row, "checked_at" | "read_at"> & { state: "none" | "connected" | "choose" | "no_match" | "ended"; chosen: string | null };

/** The one entry the founder chose; `null` until they do, and for a connection made when several could be held. */
const chosenOf = (properties: readonly string[]): string | null => (properties.length === 1 ? properties[0]! : null);

function signInClient(): SignInClient | null {
  const { GOOGLE_OAUTH_CLIENT_ID: clientId, GOOGLE_OAUTH_CLIENT_SECRET: clientSecret } = env;
  return clientId === undefined || clientSecret === undefined ? null : { clientId, clientSecret, redirectUri: new URL(CALLBACK_PATH, env.NEXT_PUBLIC_APP_URL).href };
}

/** Whether a kind is open to customers, each by its own setting. */
const isOpen = (kind: ConnectionKind): boolean => (kind === "search_console" ? env.GOOGLE_SEARCH_CONSOLE_OPEN : env.GOOGLE_BUSINESS_PROFILE_OPEN) === true;

/** Whether anyone at all may connect, so a closed deployment's Monday asks nothing of the database. */
export const connectionsPossible = (kind: ConnectionKind): boolean => signInClient() !== null && (isOpen(kind) || env.GOOGLE_REVIEW_ACCOUNT !== undefined);

/** Whether this account may connect: everyone once open, until then only the one named for Google's review. */
export const openFor = (email: string, kind: ConnectionKind): boolean =>
  connectionsPossible(kind) && (isOpen(kind) || email.trim().toLowerCase() === env.GOOGLE_REVIEW_ACCOUNT?.toLowerCase());

async function openForSite(siteId: string, kind: ConnectionKind): Promise<boolean> {
  if (!connectionsPossible(kind)) return false;
  if (isOpen(kind)) return true;
  const site = await dbAdmin().from("sites").select("user_id").eq("id", siteId).limit(1);
  const owner = site.data?.[0]?.user_id;
  if (owner === undefined) return false;
  const user = await dbAdmin().from("users").select("email").eq("id", owner).limit(1);
  return openFor(user.data?.[0]?.email ?? "", kind);
}

/** The stored row. Access sealed under the previous key is sealed again here, so it outlives that key; a write that fails leaves
 *  the old seal, which still opens, to the next read. */
async function rowOf(siteId: string, kind: ConnectionKind): Promise<Row | null> {
  const { data, error } = await dbAdmin().from("google_connections").select(HELD).eq("site_id", siteId).eq("kind", kind).limit(1);
  if (error !== null) throw new Error(`google connection: ${error.message}`);
  const row = data[0] ?? null;
  const sealed = row?.sealed == null ? null : tokens.reseal(row.sealed);
  if (row === null || row.connected_at === null || sealed === null) return row;
  await writeHeld(siteId, kind, row.connected_at, { sealed }).catch((failed) => log("google_connection_reseal_failed", { siteId, kind, message: String(failed) }));
  return { ...row, sealed };
}

/** Reads every connection that holds access while a key is being changed, which seals it again: closed, or never opened by its
 *  customer, none waits for a read of its own. With no previous key there is nothing to do. */
export async function resealAll(): Promise<void> {
  if (!isRotating()) return;
  const { data, error } = await everyRow(() => dbAdmin().from("google_connections").select("site_id, kind").eq("state", "connected").order("site_id").order("kind"));
  if (error !== null) throw new Error(`google connections: ${error.message}`);
  for (const { site_id, kind } of data) await rowOf(site_id, kind as ConnectionKind);
}

/** How the connection stands, whether or not its kind is open. Throws where unreadable. */
export async function standingOf(siteId: string, kind: ConnectionKind): Promise<ConnectionStanding> {
  const row = await rowOf(siteId, kind);
  if (row === null) return { state: "none", checked_at: null, read_at: null, chosen: null };
  const chosen = chosenOf(row.properties), state = row.state === "connected" && chosen === null ? "choose" : (row.state as ConnectionStanding["state"]);
  return { state, checked_at: row.checked_at, read_at: row.read_at, chosen };
}

/** Written only on the connection that was read, so one made or ended meanwhile stands. Named by when it was made: a filter is part
 *  of an address, and the token belongs in none. `false` where it no longer stood. */
async function writeHeld(siteId: string, kind: ConnectionKind, connectedAt: string, change: TablesUpdate<"google_connections">): Promise<boolean> {
  const { data, error } = await dbAdmin().from("google_connections").update(change).eq("site_id", siteId).eq("kind", kind).eq("state", "connected").eq("connected_at", connectedAt).select("site_id");
  if (error !== null) throw new Error(`google connection: ${error.message}`);
  return data.length > 0;
}

/** Ends the grant at Google only where no connection is left that could rest on it: a revoke ends every permission the Google
 *  account gave us, and we never learn which account stands behind another site's. Our own copy is gone either way. */
async function endGrant(refreshToken: string, send?: GscSend): Promise<void> {
  const { data, error } = await dbAdmin().from("google_connections").select("site_id").eq("state", "connected").limit(1);
  if (error === null && data.length === 0) await revokeGrant(refreshToken, send);
}

const opened = (sealed: string): string | null => {
  try {
    const value = tokens.unseal(sealed);
    return typeof value === "string" ? value : null;
  } catch {
    return null;
  }
};

const hashOf = (state: string): string => createHash("sha256").update(state).digest("hex");
/** PKCE's verifier, made again from the state on the way back, so it is stored nowhere. */
const verifierOf = (state: string): string => macFor("google-connection-pkce", state).toString("base64url");
/** What a Google account holds of a kind, to choose one from; `null` where Google did not answer. */
async function entriesIn(kind: ConnectionKind, access: GscAccess, domain: string, send?: GscSend, onRefused?: (refusal: GscRefusal) => void): Promise<Entries | null> {
  if (kind === "business_profile") {
    const held = await profileClient(access, send, onRefused).profiles();
    return held === null ? null : profileEntries(domain, held);
  }
  const held = await gscClient(access, send, onRefused).sites();
  return held === null ? null : propertyEntries(domain, held);
}

const choosable = (found: Entries): Entry[] => found.list.filter((entry) => entry.why === undefined);

/** Where Google is asked for access; `null` where the press could not be kept. The state is stored hashed, for one return. */
export async function startConnect(a: { siteId: string; kind: ConnectionKind; from: ConnectPlace; now: Date }): Promise<string | null> {
  const client = signInClient();
  if (client === null) return null;
  const state = randomBytes(32).toString("base64url");
  const { error } = await dbAdmin()
    .from("google_connections")
    .upsert({ site_id: a.siteId, kind: a.kind, attempt_hash: hashOf(state), attempt_at: a.now.toISOString(), attempt_from: a.from }, { onConflict: "site_id,kind" });
  return error === null ? signInUrl({ kind: a.kind, client, state, verifier: verifierOf(state) }) : null;
}

/** The founder back from Google. `siteId` is the signed-in founder's own, so a return started by anyone else matches no row;
 *  the first return takes the attempt, so a second finds none. Never throws. */
export async function finishConnect(a: { siteId: string; domain: string; query: URLSearchParams; now: Date; send?: GscSend }): Promise<{ from: ConnectPlace; kind: ConnectionKind; answer: ConnectAnswer }> {
  let from: ConnectPlace = "settings", kind: ConnectionKind = "search_console";
  const said = (answer: ConnectAnswer) => ({ from, kind, answer });
  try {
    const state = a.query.get("state") ?? "", client = signInClient();
    if (client === null || state === "") return said("failed");
    const taken = await dbAdmin()
      .from("google_connections")
      .update({ attempt_hash: null, attempt_at: null })
      .eq("site_id", a.siteId)
      .eq("attempt_hash", hashOf(state))
      .gt("attempt_at", new Date(a.now.getTime() - GOOGLE_CONNECTION.attemptMs).toISOString())
      .select("kind, attempt_from");
    const attempt = taken.data?.[0];
    if (taken.error !== null || attempt === undefined) return said("failed");
    from = attempt.attempt_from === "setup" ? "setup" : "settings";
    kind = attempt.kind as ConnectionKind;
    const code = a.query.get("code");
    if (code === null) return said(a.query.get("error") === "access_denied" ? "declined" : "failed");

    const granted = await exchangeCode({ kind, client, code, verifier: verifierOf(state) }, a.send);
    if (granted === null || granted === "declined") return said(granted ?? "failed");
    const { refreshToken } = granted;
    const found = await entriesIn(kind, { ...client, refreshToken }, a.domain, a.send);
    const empty = found?.list.length === 0, connected = found !== null && choosable(found).length > 0;
    const change: TablesUpdate<"google_connections"> | null =
      connected
        ? { state: "connected", sealed: tokens.seal(refreshToken), properties: [], connected_at: a.now.toISOString(), checked_at: null, read_at: null, reading: null }
        : found !== null && !empty
          ? { state: "no_match", ...FORGOTTEN, checked_at: a.now.toISOString() }
          : null;
    const stored = change === null ? null : await dbAdmin().from("google_connections").update(change).eq("site_id", a.siteId).eq("kind", kind).select("site_id");
    const kept = stored !== null && stored.error === null && stored.data.length > 0;
    if (kept && connected) return said("connected");
    // Nothing was kept of it, so it ends here.
    await endGrant(refreshToken, a.send);
    return said(empty ? "empty" : kept ? "no-match" : "failed");
  } catch {
    log("google_connection_unfinished", { siteId: a.siteId, kind });
    return said("failed");
  }
}

/** What a choice that is gone leaves: the access, and the founder asked again. */
export const UNCHOSEN = { properties: [], reading: null, read_at: null } satisfies TablesUpdate<"google_connections">;
/** What goes with the access. */
const FORGOTTEN = { sealed: null, ...UNCHOSEN } satisfies TablesUpdate<"google_connections">;

export const log = (event: string, fields: Record<string, unknown>): void => console.log(JSON.stringify({ event, ...fields }));
const day = (at: Date): string => at.toISOString().slice(0, 10);

const KIND = "search_console";

/** Each search the website's own pages were shown for, most shown first. Another host of the domain, ours among them, is left out. */
function shownOf(domain: string, rows: readonly { page: string; query: string; impressions: number; position: number }[]): ShownSearch[] {
  const shown = new Map<string, ShownSearch>();
  for (const row of rows) {
    if (row.position <= 0 || hostOf(row.page) !== hostOf(domain)) continue;
    const query = normalised(row.query), before = shown.get(query);
    shown.set(query, { query, impressions: row.impressions + (before?.impressions ?? 0), position: Math.min(row.position, before?.position ?? Infinity) });
  }
  return [...shown.values()].sort((x, y) => y.impressions - x.impressions).slice(0, GOOGLE_CONNECTION.kept);
}

/** A connection's access opened for one reading, and the only two ways to write what came of it. `null` where the kind is closed
 *  or nothing is held; one no key of ours opens can never be read again, so it ends here. */
export async function heldAccess(a: { siteId: string; kind: ConnectionKind; now: Date; send?: GscSend }): Promise<{
  access: GscAccess;
  chosen: string | null;
  write: (change: TablesUpdate<"google_connections">) => Promise<boolean>;
  end: (state: "ended" | "no_match", revoke: boolean) => Promise<void>;
} | null> {
  const client = signInClient();
  if (client === null || !(await openForSite(a.siteId, a.kind))) return null;
  const { sealed, connected_at: made, properties = [] } = (await rowOf(a.siteId, a.kind)) ?? {};
  if (sealed == null || made == null) return null;
  const refreshToken = opened(sealed);
  const write = (change: TablesUpdate<"google_connections">): Promise<boolean> => writeHeld(a.siteId, a.kind, made, change);
  const end = async (state: "ended" | "no_match", revoke: boolean): Promise<void> => {
    await write({ state, ...FORGOTTEN, checked_at: a.now.toISOString() });
    if (revoke && refreshToken !== null) await endGrant(refreshToken, a.send);
    log("google_connection_read", { siteId: a.siteId, kind: a.kind, outcome: state });
  };
  if (refreshToken === null) return (await end("ended", false), null);
  return { access: { ...client, refreshToken }, chosen: chosenOf(properties), write, end };
}

/** Google's word that the founder ended the access, and not that it could not answer. */
export const accessEnded = (refusal: GscRefusal | undefined): boolean => refusal?.step === "token" && refusal.googleReason === "invalid_grant";

interface Choosing {
  siteId: string;
  kind: ConnectionKind;
  domain: string;
  now: Date;
  send?: GscSend;
}

/** The entries the founder chooses from, asked of Google each time; `null` where it did not answer. Never throws. */
export async function entriesToChoose(a: Choosing): Promise<Entries | null> {
  try {
    const connection = await heldAccess(a);
    if (connection === null) return null;
    let refusal: GscRefusal | undefined;
    const found = await entriesIn(a.kind, connection.access, a.domain, a.send, (last) => (refusal = last));
    if (found === null && accessEnded(refusal)) await connection.end("ended", false);
    return found;
  } catch (error) {
    log("google_connection_failed", { siteId: a.siteId, kind: a.kind, message: String(error) });
    return null;
  }
}

/** Keeps the one entry the founder chose; `false` where Google's own list does not hold it for this website, or nothing was kept. */
export async function chooseEntry(a: Choosing & { id: string }): Promise<boolean> {
  const connection = await heldAccess(a);
  const found = connection === null ? null : await entriesIn(a.kind, connection.access, a.domain, a.send);
  if (connection === null || found === null || !choosable(found).some((entry) => entry.id === a.id)) return false;
  if (connection.chosen === a.id) return true;
  // Made anew, so a reading of the one before that is still under way is not written beside this one.
  return connection.write({ ...UNCHOSEN, properties: [a.id], connected_at: a.now.toISOString(), checked_at: null });
}

/** The week's reading of the one chosen property, before the week is measured, and again for a changed website. An unread one keeps
 *  the connection and is not measured; an ended or unmatched one drops the access; a choice that is gone is asked for again. Never throws. */
export async function readConnection(a: { siteId: string; domain: string; now: Date; send?: GscSend }): Promise<void> {
  try {
    const connection = await heldAccess({ ...a, kind: KIND });
    if (connection === null || connection.chosen === null) return;
    const { chosen, write, end } = connection, checked_at = a.now.toISOString();
    let refusal: GscRefusal | undefined;
    const google = gscClient(connection.access, a.send, (last) => (refusal = last));
    const held = await google.sites();
    if (held === null && accessEnded(refusal)) return await end("ended", false);
    const ours = held === null ? null : choosable(propertyEntries(a.domain, held));
    if (ours?.length === 0) return await end("no_match", true);
    if (ours?.some((entry) => entry.id === chosen) === false) {
      await write({ ...UNCHOSEN, checked_at });
      return log("google_connection_read", { siteId: a.siteId, kind: KIND, outcome: "choose" });
    }
    const start = day(new Date(a.now.getTime() - SEARCH_READING_WINDOW_D * DAY_MS));
    const read = held === null ? null : await google.performance(chosen, start, day(a.now), true, GOOGLE_CONNECTION.rows);
    if (read === null) {
      await write({ checked_at });
      return log("google_connection_read", { siteId: a.siteId, kind: KIND, outcome: "unread", ...refusal });
    }
    const searches = shownOf(a.domain, read);
    await write({ checked_at, read_at: checked_at, reading: { searches } as unknown as Json });
    log("google_connection_read", { siteId: a.siteId, kind: KIND, outcome: "read", searches: searches.length });
  } catch (error) {
    log("google_connection_failed", { siteId: a.siteId, kind: KIND, message: String(error) });
  }
}

/** The searches the last check read, or none where there is no connection, it ended, or that check could not be made. */
export async function shownSearches(siteId: string): Promise<readonly ShownSearch[]> {
  if (!(await openForSite(siteId, KIND))) return [];
  const row = await rowOf(siteId, KIND);
  if (row?.state !== "connected" || chosenOf(row.properties) === null || row.read_at === null || row.read_at !== row.checked_at) return [];
  return (row.reading as { searches?: ShownSearch[] } | null)?.searches ?? [];
}

/** Deletes one kind of connection, or all of a site's, with the access and the reading; `false` where it still stands. Nothing to
 *  delete is done. */
export async function disconnect(siteId: string, kind: ConnectionKind | "all", send?: GscSend): Promise<boolean> {
  const held = dbAdmin().from("google_connections").delete().eq("site_id", siteId);
  const { data, error } = await (kind === "all" ? held : held.eq("kind", kind)).select("sealed");
  if (error !== null) return false;
  for (const { sealed } of data) {
    const refreshToken = sealed === null ? null : opened(sealed);
    if (refreshToken !== null) await endGrant(refreshToken, send).catch(() => undefined);
  }
  return true;
}
