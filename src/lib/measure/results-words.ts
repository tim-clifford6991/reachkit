// SPEC §4 *Overview's four tiles* — each tile's name, what its figure is read against and its lines as copy keys, so Overview
// and the Monday mail say every state in the same words; each surface brings its own number and date formats.
import { copy, type CopyKey } from "@/lib/presentation/copy";
import type { GoogleShown, Tile, TileKey } from "./results";

export interface Said {
  text: CopyKey;
  vars?: Record<string, string>;
}

export interface TileFormat {
  count(n: number): string;
  /** The day a check, a go-live or a count's start falls on. */
  day(at: Date): string;
}

export const TILE_NAME: Readonly<Record<TileKey, CopyKey>> = {
  pages: "overview.tile.pages.name",
  google: "overview.tile.google.name",
  ai: "overview.tile.ai.name",
  visits: "overview.tile.visits.name",
};
const NONE_OF: Readonly<Record<TileKey, CopyKey>> = {
  pages: "overview.tile.pages.none.of",
  google: "overview.tile.google.none.of",
  ai: "overview.tile.google.none.of",
  visits: "overview.tile.visits.due",
};
/** The next Monday's check, and the next page's go-live where one is set. */
export interface TileDays {
  due: Date;
  goLive: Date | null;
}

/** What a week that could not be checked names. */
const TILE_UNREAD: Readonly<Record<TileKey, CopyKey>> = {
  pages: "overview.tile.short.google",
  google: "overview.tile.short.google",
  ai: "overview.tile.unread.ai",
  visits: "overview.tile.unread.visits",
};

/** What the figure is read against, beside it; `null` for Pages Live and where there is no figure. */
export function besideWords(tile: Tile, f: TileFormat): Said | null {
  const of = tile.of;
  if (of.kind === "count") return { text: of.m === 1 ? "overview.tile.of.one" : "overview.tile.of", vars: { m: f.count(of.m) } };
  if (of.kind === "window") return of.since === null ? { text: "overview.tile.visits.of" } : { text: "overview.tile.visits.since", vars: { date: f.day(of.since) } };
  return null;
}

/** Why there is no figure yet, and when it comes where `d` is known; `null` where it was counted. */
export function reasonWords(tile: Tile, d: TileDays | null, f: TileFormat): Said | null {
  switch (tile.of.kind) {
    case "due":
      return d === null ? { text: "overview.tile.due.of" } : { text: "overview.tile.due.change", vars: { date: f.day(d.due) } };
    case "none":
      return tile.key === "pages" && d?.goLive != null ? { text: "overview.tile.pages.none.change", vars: { day: f.day(d.goLive) } } : { text: NONE_OF[tile.key] };
    case "unread":
      return { text: "overview.tile.change.unread", vars: { what: copy(TILE_UNREAD[tile.key]) } };
    case "wordpress":
      return { text: tile.key === "ai" ? "overview.tile.ai.wordpress" : "overview.tile.visits.wordpress" };
    default:
      return null;
  }
}

/** The line beneath the figure; AI's mentions are a second one, never said as 0. A tile with nothing to say has none. */
export function lineWords(tile: Tile, d: TileDays, f: TileFormat): Said[] {
  const why = reasonWords(tile, d, f);
  if (why !== null) return [why];
  if (tile.change?.kind === "unread") return [{ text: "overview.tile.change.unread", vars: { what: copy(TILE_UNREAD[tile.key]) } }];
  if (tile.shown !== undefined) return [shownWords(tile.shown, f)];
  if (tile.key === "ai") {
    const k = tile.mentioned?.k ?? 0;
    return [{ text: "overview.tile.ai.window" }, ...(k === 0 ? [] : [{ text: k === 1 ? "overview.tile.ai.named.one" : "overview.tile.ai.named", vars: { k: f.count(k) } } as const])];
  }
  if (tile.fresh) return [{ text: "overview.tile.pages.new", vars: { n: f.count(tile.fresh) } }];
  return tile.fromGoogle ? [{ text: "overview.tile.visits.google", vars: { c: f.count(tile.fromGoogle) } }] : [];
}

function shownWords(s: GoogleShown, f: TileFormat): Said {
  if (s.kind === "no-console") return { text: "overview.tile.google.no-console" };
  if (s.kind === "shown") return s.n === 0 ? { text: "overview.tile.google.shown.none" } : s.n === 1 ? { text: "overview.tile.google.shown.one" } : { text: "overview.tile.google.shown", vars: { n: f.count(s.n) } };
  const c = f.count(s.visited);
  if (s.start === null) return s.visited === 0 ? { text: "overview.tile.google.not-in" } : { text: "overview.tile.google.visited.not-in", vars: { c } };
  const date = f.day(new Date(`${s.start}T12:00:00Z`));
  return s.visited === 0 ? { text: "overview.tile.google.counts-start", vars: { date } } : { text: "overview.tile.google.visited", vars: { c, date } };
}

/** The times shown against last Monday's check: up or down, or nothing. */
export function changeWords(tile: Tile, f: TileFormat): Said | null {
  const change = tile.change;
  return change?.kind === "up" || change?.kind === "down" ? { text: `overview.tile.change.${change.kind}`, vars: { n: f.count(change.n) } } : null;
}

/** Visits' clicks through, on its detail and in the mail that tells the first one; none while clicks are off or no visit was counted. */
export function clicksWords(tile: Tile | undefined, f: Pick<TileFormat, "count">): Said | null {
  const c = tile?.clicks;
  if (c == null || !tile?.n) return null;
  return c === 0 ? { text: "overview.tile.visits.clicks.none" } : c === 1 ? { text: "overview.tile.visits.clicks.one" } : { text: "overview.tile.visits.clicks", vars: { c: f.count(c) } };
}
