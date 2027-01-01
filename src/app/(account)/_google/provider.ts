// SPEC §5 *Google connections*: the one read behind setup's rows and Settings' lines, every sentence of a kind already written.
import { cache } from "react";
import { copy } from "@/lib/presentation/copy";
import { formatShortDay } from "@/lib/presentation/format";
import { nextDueAfter, siteZone } from "@/lib/scan/weekly/week";
import type { ConnectionKind, ConnectionStanding, ConnectPlace } from "@/lib/google/connection";
import type { ProfileName } from "@/lib/vendors/gbp";
import { appAccount, isDemoAccount, type AppAccount } from "../app/_session/account";

export interface GoogleModel {
  kind: ConnectionKind;
  state: ConnectionStanding["state"];
  label: string;
  lead: string;
  /** What Google is asked for, and what we do with it. */
  access: readonly string[];
  /** What disconnecting takes. */
  leaving: string;
  /** Said where the Google account holds nothing of this kind. */
  empty: string;
  /** What stands under the line until it changes: a step left, no match, access ended, or the last check not measured. */
  line: string | null;
  /** While connected, what was last read, or what comes first. */
  read: string;
  /** The profiles to choose from, still being asked of Google; absent where there is nothing to choose. */
  profiles?: Promise<readonly ProfileName[] | null>;
}

/** A local business knows its profile better than Search Console, so setup names it first. */
const ORDER: Record<ConnectPlace, readonly ConnectionKind[]> = { setup: ["business_profile", "search_console"], settings: ["search_console", "business_profile"] };

/** Whether the kind is offered here at all: Search Console needs a website of their own, and setup names a profile only to a business with a town or area. */
async function offered(kind: ConnectionKind, place: ConnectPlace, account: AppAccount): Promise<boolean> {
  if (kind === "search_console") return account.homepage === undefined && account.domain !== "";
  if (place === "settings") return true;
  const { declaredAnswers } = await import("@/lib/market/changes/declared");
  return (await declaredAnswers(account.siteId)).area?.place != null;
}

/** The connections to draw, in the place's order: each one offered here, and each whose access we hold, which can always be ended. None for the live demo. */
export const readGoogle = cache(async function readGoogle(place: ConnectPlace): Promise<readonly GoogleModel[]> {
  const asked = await appAccount();
  if (!asked.ok || isDemoAccount(asked.account)) return [];
  const { openFor, standingOf } = await import("@/lib/google/connection");
  const { pageAccount } = await import("@/lib/account/identity");
  const email = (await pageAccount())?.email ?? "", { account } = asked;
  const models = await Promise.all(
    ORDER[place].map(async (kind) => {
      const standing = await standingOf(account.siteId, kind), held = standing.state === "connected" || standing.state === "choose";
      if (!openFor(email, kind)) return held ? [closedModel(modelOf(kind, account, { ...standing, state: "connected" }))] : [];
      return held || (await offered(kind, place, account)) ? [modelOf(kind, account, standing)] : [];
    })
  );
  return models.flat();
});

/** Access held while its kind is closed: nothing is read or left to choose, so it promises no check and only disconnects. */
const closedModel = (model: GoogleModel): GoogleModel => ({ ...model, line: null, read: copy("settings.google.state.connected") });

function modelOf(kind: ConnectionKind, account: AppAccount, { state, checked_at, read_at }: ConnectionStanding): GoogleModel {
  const { siteId, domain } = account, zone = siteZone(account.timeZone), now = new Date();
  const day = (at: string | null): string => (at === null ? "" : formatShortDay(new Date(at), zone));
  const date = day(checked_at), ended = state === "ended" ? copy("settings.google.ended", { date }) : null;
  if (kind === "business_profile") {
    const held = state === "connected" || state === "choose";
    return {
      kind,
      state,
      label: copy("settings.profile.label"),
      lead: copy("settings.profile.lead"),
      access: [...(held ? [] : [copy("settings.profile.access")]), copy("settings.profile.access.ours")],
      leaving: copy("settings.profile.disconnect.line"),
      empty: copy("settings.profile.empty"),
      line: state === "choose" ? copy("settings.profile.choose") : ended,
      read: read_at === null ? copy("settings.profile.connected") : copy("settings.profile.read", { date: day(read_at) }),
      ...(state === "choose" ? { profiles: import("@/lib/google/profile").then((m) => m.profilesToChoose({ siteId, now })) } : {}),
    };
  }
  const next = formatShortDay(nextDueAfter({ at: now, zone }), zone);
  const unread = state === "connected" && checked_at !== null && checked_at !== read_at;
  return {
    kind,
    state,
    label: copy("settings.google.label"),
    lead: copy("settings.google.lead"),
    access: [copy("settings.google.access", { domain })],
    leaving: copy("settings.google.disconnect.line"),
    empty: copy("settings.google.empty"),
    line: state === "no_match" ? copy("settings.google.no-match", { domain }) : unread ? copy("settings.google.unread", { date, next }) : ended,
    read: read_at === null ? copy("settings.google.connected", { date: next }) : copy("settings.google.read", { date: day(read_at), next }),
  };
}
