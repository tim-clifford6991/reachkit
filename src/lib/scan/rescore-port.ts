// What the re-score asks of its store and its queue, and the rows both speak in.
import type { Drivers } from "@/lib/measure/score";
import type { RunRecord, ScoreMove } from "./derivation";
import type { StoredRead } from "./home-reads";
import type { OwnReads } from "./own-reads";
import type { ReportChange, StoredAnswer } from "./rescore";
import type { ScanStatus } from "./store";

/** A stored scan before its report is read. */
export interface ScanRef {
  id: string;
  domain: string;
  createdAt: string;
  siteId: string | null;
  /** The public report of its domain, or its site's newest finished pass. */
  isCurrent: boolean;
  freePageState?: string | null;
}

/** A `scans` row as stored, with its report's checksum. */
export interface StoredScanRow extends ScanRef {
  status: ScanStatus;
  score: number | null;
  drivers: unknown;
  /** `md5(report::text)`, the guard an apply writes under. */
  md5: string;
  report: unknown;
}

export interface StoredSiteRow {
  id: string;
  domain: string;
  category?: string | null;
  competitors: readonly string[];
  market: Record<string, unknown> | null;
}

export interface ScanWrite {
  id: string;
  md5: string;
  /** The stored report still holds raw robots rules: they are dropped before the write, which copies the whole row. */
  rawRules?: boolean;
  changes: readonly ReportChange[];
  score: number | null;
  status: ScanStatus;
  drivers: Drivers;
  at: string;
  by: string;
}

/** A stored profile's name as the column holds it, with its stored home title (which cases the name). Read only through `storedSiteName`. */
export interface StoredProfileName {
  domain: string;
  site_name: string | null;
  home_title: string | null;
}

/** A stored name the re-score writes again, guarded by the one it read. */
export interface ProfileNameWrite {
  domain: string;
  from: string;
  to: string | null;
}

export interface SiteWrite {
  id: string;
  market: Record<string, unknown>;
  competitors: readonly string[];
  /** The competitors stored when this was worked out: changed since, nothing is written. */
  was: readonly string[];
  /** Only where the market is withdrawn. */
  category?: null;
}

export interface RescoreStore {
  /** The sites a release scores again: each whose account has access now, and every test site. Throws where that cannot be read. */
  scoredSites(): Promise<ReadonlySet<string>>;
  /** These sites' own scans that have a report. */
  scans(siteIds: readonly string[]): Promise<readonly ScanRef[]>;
  /** One of them with its report; `null` where it is gone. */
  report(scan: ScanRef): Promise<StoredScanRow | null>;
  /** The home page reads stored for `https://<domain>/`: the ones reports
   *  measured at `onPageAt` are scored with, or every one where it is absent. */
  homeReads(domain: string, onPageAt?: readonly number[]): Promise<readonly StoredRead[]>;
  sites(): Promise<readonly StoredSiteRow[]>;
  profiles(domains: readonly string[]): Promise<readonly StoredProfileName[]>;
  /** A paying site's scan's own-document reads, in the order read, and the stored reads of the pages ReachKit had live for the site then (`livePagesAt`). */
  ownReads(scan: Pick<StoredScanRow, "id" | "siteId" | "createdAt">): Promise<OwnReads>;
  /** The AI Mode and ChatGPT answers a scan bought, as `fetches` keeps them; `keep` narrows them by cache key before any payload is read. */
  answers(scanId: string, keep?: (key: string) => boolean): Promise<readonly StoredAnswer[]>;
  /** False where the report's checksum is no longer `md5`: nothing written. */
  writeScan(write: ScanWrite): Promise<boolean>;
  writeSite(write: SiteWrite): Promise<void>;
  /** False where the stored name is no longer `from`: nothing written. */
  writeProfileName(write: ProfileNameWrite): Promise<boolean>;
  /** The JSON length of every row downloaded so far, an estimate of egress,
   *  and the part of it that was payloads read to refresh their facts. */
  readBytes?(): { read: number; refresh: number };
}

export interface RescoreOptions {
  apply: boolean;
  /** Where set, the guard is decided before any write. */
  guard?: { unreadableBefore: number | null };
  /** The deployed commit. */
  version: string;
  /** The deployed derivation; `null` where the build carried none. */
  derivation?: string | null;
  at: Date;
}

export interface RescoreAnswer {
  scansRead: number;
  scansChanged: number;
  /** Site-level rows that move: a paying site's rival set, and a stored profile's name. */
  sitesMoved: number;
  /** Apply only; 0 on a dry run. */
  scansWritten: number;
  /** Apply only: scans whose report changed after it was read. */
  scansLeft: number;
  /** Stored scans this build could not read. */
  scansUnreadable: number;
  /** The scans that still read differently from the deployed code after
   *  this run: every one a dry run would move, the ones an apply left. */
  stale: readonly string[];
  /** Every score or rival count the run moves, for the guard. */
  scoreMoves: readonly ScoreMove[];
  /** Why the guard stopped the run, or the apply still lags; `null` otherwise. */
  held: string | null;
  summary: string;
}

/** A `rescore_runs` row inserted by hand or asked for by the tick itself, claimed by this run. */
export interface RescoreRequest {
  id: string;
  mode: "dry" | "apply";
  /** True where the tick asked it: its apply is guarded. */
  auto?: boolean;
}

export interface RescoreQueue {
  /** The oldest request not yet started, marked started; `null` where none
   *  waits or another tick claimed it first. */
  claim(at: Date): Promise<RescoreRequest | null>;
  /** Every run so far, oldest first. */
  runs(): Promise<readonly RunRecord[]>;
  /** A request the tick asks for itself (`auto`). */
  ask(mode: RescoreRequest["mode"], at: Date): Promise<void>;
  answer(id: string, answer: RescoreAnswer, o: RescoreOptions): Promise<void>;
  /** Closes every request started and not finished: its run is over. One still running writes its own answer over this. */
  failed(error: string, derivation: string | null): Promise<void>;
}
