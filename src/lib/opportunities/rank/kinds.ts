// SPEC §6 *What the verdicts steer* — how the site's live pages of each content type are judged, and the one part a new
// topic of that type takes from it. Pure; a weight, never a hold.
import { KIND_NOT_WORKING_AT } from "@/lib/config/constants";
import { canonicalUrl } from "@/lib/measure/page-reading";
import { contentTypeOf, type ContentType } from "../content-type";
import type { PlanReason } from "../types";
import { POINTS } from "./points";

/** One live version of a page: what it was written as, and its own latest verdict, `null` where no week judged it. */
export interface JudgedVersion {
  url: string;
  row: Parameters<typeof contentTypeOf>[0];
  latest: { week: string; verdict: string } | null;
}

/** The live pages of one content type whose latest verdict is *Working*, and those *Not moving*. */
export interface KindRecord {
  working: number;
  notMoving: number;
}

/** Each address counts once, oldest version first: as the new page it was written as, which a later update of it does not
 *  change, by the latest verdict any of its versions holds. */
export function kindsOf(versions: readonly JudgedVersion[]): Map<ContentType, KindRecord> {
  const pages = new Map<string, { kind: ContentType | null; latest: JudgedVersion["latest"] }>();
  for (const { url, row, latest } of versions) {
    const key = canonicalUrl(url), held = pages.get(key) ?? { kind: null, latest: null };
    const kind = contentTypeOf(row);
    pages.set(key, {
      kind: kind === null || kind === "update" ? held.kind : kind,
      latest: latest !== null && (held.latest === null || latest.week >= held.latest.week) ? latest : held.latest,
    });
  }
  const kinds = new Map<ContentType, KindRecord>();
  for (const { kind, latest } of pages.values()) {
    if (kind === null || (latest?.verdict !== "working" && latest?.verdict !== "not_working")) continue;
    const held = kinds.get(kind) ?? { working: 0, notMoving: 0 };
    kinds.set(kind, latest.verdict === "working" ? { ...held, working: held.working + 1 } : { ...held, notMoving: held.notMoving + 1 });
  }
  return kinds;
}

/** The part a topic of `kind` takes, with the counts it was decided on; `null` where the verdicts say neither. */
export function kindPart(kind: ReturnType<typeof contentTypeOf>, kinds: ReadonlyMap<ContentType, KindRecord> | undefined): PlanReason["parts"][number] | null {
  const record = kind === null ? undefined : kinds?.get(kind);
  if (kind === null || record === undefined) return null;
  if (record.working >= 1 && record.working >= record.notMoving) return { part: "works_here", n: POINTS.works, kind, ...record };
  if (record.notMoving >= KIND_NOT_WORKING_AT && record.working === 0) return { part: "not_working_here", n: POINTS.notWorkingHere, kind, ...record };
  return null;
}
