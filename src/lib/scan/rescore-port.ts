// What scoring a stored scan again asks of its store, and the rows it speaks in.
import type { Drivers } from "@/lib/measure/score";
import type { StoredRead } from "./home-reads";
import type { ReportChange } from "./rescore";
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

export interface ScanWrite {
  id: string;
  md5: string;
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

export interface RescoreStore {
  /** A scan with its report; `null` where it is gone. */
  report(scan: ScanRef): Promise<StoredScanRow | null>;
  /** Every home page read stored for `https://<domain>/`. */
  homeReads(domain: string): Promise<readonly StoredRead[]>;
  profiles(domains: readonly string[]): Promise<readonly StoredProfileName[]>;
  /** False where the report's checksum is no longer `md5`: nothing written. */
  writeScan(write: ScanWrite): Promise<boolean>;
}
