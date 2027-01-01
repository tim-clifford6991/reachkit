// SPEC §5 *Google connections*: the one read behind setup's rows and Settings' lines, every sentence of a kind already written.
import { cache } from "react";
import { copy } from "@/lib/presentation/copy";
import { formatShortDay } from "@/lib/presentation/format";
import { nextDueAfter, siteZone } from "@/lib/scan/weekly/week";
import type { ConnectionKind, ConnectionStanding, ConnectPlace } from "@/lib/google/connection";
import type { NotOurs } from "@/lib/google/entries";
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
  /** The choice's own words, by kind. */
  choose: { open: string; label: string; save: string };
  /** What the account holds, still being asked of Google; absent where no access is held or the kind is closed. */
  choice?: Promise<GoogleChoice | null>;
  /** The chosen one's name, where there is one. A profile's is kept nowhere, so it too is still being asked. */
  chosen?: Promise<string | null>;
}

interface GoogleChoice {
  list: readonly { id: string; name: string; why: string | null }[];
  /** The one already selected. */
  picked: string | null;
  /** Said where nothing in the list can be chosen. */
  none: string | null;
  /** Said where two entries fit equally: how to tell which is theirs. */
  tied: string | null;
}

const WHY = { other: "settings.google.choose.other", part: "settings.google.choose.part", unverified: "settings.google.choose.unverified" } as const satisfies Record<NotOurs, string>;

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
      return held || (await offered(kind, place, account)) ? [withChoice(modelOf(kind, account, standing), account, standing.chosen)] : [];
    })
  );
  return models.flat();
});

/** The same choice for both kinds: made once connected, and open to change after. */
function withChoice(model: GoogleModel, { siteId, domain }: AppAccount, chosen: string | null): GoogleModel {
  const { kind, state } = model;
  if (state !== "connected" && state !== "choose") return model;
  const choice = import("@/lib/google/connection")
    .then((google) => google.entriesToChoose({ siteId, domain, kind, now: new Date() }))
    .then((found): GoogleChoice | null => {
      if (found === null) return null;
      const list = found.list.map(({ id, name, why }) => ({ id, name, why: why === undefined ? null : copy(WHY[why]) }));
      const none = list.length === 0 ? model.empty : list.every((entry) => entry.why !== null) ? copy("settings.google.no-match", { domain }) : null;
      return { list, picked: chosen ?? found.best, none, tied: found.tied ? copy("settings.google.choose.www") : null };
    });
  if (chosen === null) return { ...model, choice };
  const named = kind === "search_console" ? import("@/lib/google/entries").then(({ propertyName }) => propertyName(chosen)) : choice.then((found) => found?.list.find((entry) => entry.id === chosen)?.name ?? null);
  return { ...model, choice, chosen: named };
}

/** Access held while its kind is closed: nothing is read or left to choose, so it promises no check and only disconnects. */
const closedModel = (model: GoogleModel): GoogleModel => ({ ...model, line: null, read: copy("settings.google.state.connected") });

function modelOf(kind: ConnectionKind, account: AppAccount, { state, checked_at, read_at }: Omit<ConnectionStanding, "chosen">): GoogleModel {
  const { domain } = account, zone = siteZone(account.timeZone), now = new Date();
  const day = (at: string | null): string => (at === null ? "" : formatShortDay(new Date(at), zone));
  // A choice still to be made has been checked only where the one before it was lost.
  const unchosen = (first: "settings.google.choose" | "settings.profile.choose"): string => copy(checked_at === null ? first : "settings.google.choose.gone");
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
      line: state === "choose" ? unchosen("settings.profile.choose") : ended,
      read: read_at === null ? copy("settings.profile.connected") : copy("settings.profile.read", { date: day(read_at) }),
      choose: { open: copy("settings.profile.choose.open"), label: copy("settings.profile.choose.label"), save: copy("settings.profile.choose.save") },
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
    line: state === "choose" ? unchosen("settings.google.choose") : state === "no_match" ? copy("settings.google.no-match", { domain }) : unread ? copy("settings.google.unread", { date, next }) : ended,
    read: read_at === null ? copy("settings.google.connected", { date: next }) : copy("settings.google.read", { date: day(read_at), next }),
    choose: { open: copy("settings.google.choose.open"), label: copy("settings.google.choose.label"), save: copy("settings.google.choose.save") },
  };
}
