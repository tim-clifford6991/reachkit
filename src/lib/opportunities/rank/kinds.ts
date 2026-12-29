// SPEC §6 *What the verdicts steer* — how the site's live pages of each subject and content type are judged, and the one
// part a new topic takes from them. Pure; a weight, never a hold.
import { KIND_NOT_WORKING_AT, POINTS } from "@/lib/config/constants";
import { canonicalUrl } from "@/lib/measure/page-reading";
import { CONTENT_TYPES, contentTypeOf, type ContentType } from "../content-type";
import type { PlanReason } from "../types";

/** One version of a live page: what it was written as, and its own latest verdict, `null` where no week judged it. */
export interface JudgedVersion {
  url: string;
  opportunityId: string;
  row: Parameters<typeof contentTypeOf>[0];
  latest: { week: string; verdict: string } | null;
  publishedAt?: string | null;
  /** The type its draft was written as, which thin research may have changed. */
  writtenAs?: string | null;
  /** A version a later one took the place of: it says what the page was written as and how it was last judged. */
  replaced?: true;
  /** Whether its reading shows a fall (`fell`); absent where it has none. */
  fell?: boolean;
}

/** The live pages of one subject or content type whose latest verdict is *Working*, and those *Not moving*. */
export interface KindRecord {
  working: number;
  notMoving: number;
}

interface JudgedPage {
  kind: ContentType | null;
  subject: string | null;
  latest: JudgedVersion["latest"];
  fell: boolean;
}

const writtenKind = ({ row, writtenAs }: JudgedVersion): ContentType | null => CONTENT_TYPES.find((type) => type === writtenAs) ?? contentTypeOf(row);

/** Each address once, from its versions oldest first: what it was written as, which an update does not change, and the
 *  latest verdict any of them holds. */
function pagesOf(versions: readonly JudgedVersion[]): Map<string, JudgedPage> {
  const pages = new Map<string, JudgedPage>();
  for (const version of versions) {
    const key = canonicalUrl(version.url), held = pages.get(key), kind = writtenKind(version), { latest } = version;
    pages.set(key, {
      kind: kind === null || kind === "update" ? (held?.kind ?? null) : kind,
      subject: version.row.evidence?.subject || (held?.subject ?? null),
      latest: latest !== null && (held?.latest == null || latest.week >= held.latest.week) ? latest : (held?.latest ?? null),
      fell: version.fell ?? held?.fell ?? false,
    });
  }
  return pages;
}

/** A page that fell keeps its label and lifts nothing. */
const works = (page: JudgedPage | undefined): boolean => page?.latest?.verdict === "working" && !page.fell;

function recordsBy<K extends string>(versions: readonly JudgedVersion[], keyOf: (page: JudgedPage) => K | null): Map<K, KindRecord> {
  const records = new Map<K, KindRecord>();
  for (const page of pagesOf(versions).values()) {
    const key = keyOf(page), working = works(page);
    if (key === null || (!working && page.latest?.verdict !== "not_working")) continue;
    const held = records.get(key) ?? { working: 0, notMoving: 0 };
    records.set(key, working ? { ...held, working: held.working + 1 } : { ...held, notMoving: held.notMoving + 1 });
  }
  return records;
}

export const kindsOf = (versions: readonly JudgedVersion[]): Map<ContentType, KindRecord> => recordsBy(versions, (page) => page.kind);
export const subjectRecordsOf = (versions: readonly JudgedVersion[]): Map<string, KindRecord> => recordsBy(versions, (page) => page.subject);

/** Every version of the pages that work. */
export function workingVersions(versions: readonly JudgedVersion[]): JudgedVersion[] {
  const pages = pagesOf(versions);
  return versions.filter((version) => works(pages.get(canonicalUrl(version.url))));
}

/** When a page of each content type was last put live, in ms: each address counts once, as the page it first was. */
export function lastPublished(versions: readonly JudgedVersion[]): Map<ContentType, number> {
  const pages = new Set<string>(), last = new Map<ContentType, number>();
  for (const version of versions) {
    const kind = writtenKind(version), key = canonicalUrl(version.url), at = Date.parse(version.publishedAt ?? "");
    if (version.replaced || pages.has(key) || kind === null || kind === "update" || Number.isNaN(at)) continue;
    pages.add(key);
    last.set(kind, Math.max(at, last.get(kind) ?? 0));
  }
  return last;
}

/** The one part a new page takes, with the counts it was decided on: its subject's record where a page of it is judged,
 *  else its type's; `null` where that says neither. */
export function learnedPart(o: JudgedVersion["row"], learned: { kinds?: ReadonlyMap<ContentType, KindRecord>; subjectRecords?: ReadonlyMap<string, KindRecord> }): PlanReason["parts"][number] | null {
  const kind = contentTypeOf(o), subject = o.evidence?.subject ?? "";
  if (kind === null || kind === "update") return null;
  const own = learned.subjectRecords?.get(subject), record = own ?? learned.kinds?.get(kind);
  if (record === undefined) return null;
  const from = own === undefined ? { kind } : { subject };
  if (record.working >= 1 && record.working >= record.notMoving) return { part: "works_here", n: POINTS.works, ...from, ...record };
  if (record.notMoving >= KIND_NOT_WORKING_AT && record.working === 0) return { part: "not_working_here", n: POINTS.notWorkingHere, ...from, ...record };
  return null;
}
