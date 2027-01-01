// Which headline each public address's share picture carries, and the picture's own address.
import { copy } from "@/lib/presentation/copy";
import { ANSWERS, COMPARISONS, TEARDOWNS } from "../_library";
import { STATISTICS } from "../_library/statistics";
import { TOOLS } from "../tools/_check/tools";
import { pictureVersion } from "./picture";

const SHARE_CARD_PATH = "/share-card";

/** The landing's title: its headline, closed with AI in general. */
const HOME = `${copy("landing.headline")} AI`;

/** The pages with a subject of their own; every other one shows the home's. */
const HEADLINES: ReadonlyMap<string, string> = new Map([
  ["/pricing", copy("pricing.title")],
  ["/how-it-works", copy("how.headline")],
  ["/website-setup", copy("website.title")],
  ["/scans", copy("gallery.heading")],
  ["/tools", copy("tools.title")],
  ...TOOLS.map((t) => [t.path, copy(t.name)] as const),
  ["/compare", copy("compare.title", { count: COMPARISONS.length })],
  ["/teardowns", copy("teardowns.title")],
  [STATISTICS.path, STATISTICS.title],
  ...COMPARISONS.map((c) => [`/compare/${c.slug}`, c.heading ?? c.title] as const),
  ...TEARDOWNS.map((t) => [`/teardowns/${t.slug}`, t.title] as const),
  ...ANSWERS.map((a) => [`/answers/${a.slug}`, a.title] as const),
]);

export const SUBJECT_PATHS: readonly string[] = [...HEADLINES.keys()];

export function headlineAt(path: string): string {
  return HEADLINES.get(path) ?? HOME;
}

export interface SharePicture {
  readonly url: string;
  readonly alt: string;
}

export function sharePicture(path: string): SharePicture {
  const headline = headlineAt(path);
  const own = HEADLINES.has(path) ? path : "";
  return {
    url: `${SHARE_CARD_PATH}${own}?v=${pictureVersion(headline, copy("turn.banner"))}`,
    alt: copy("meta.og.alt", { headline }),
  };
}

/** A report's picture: `says` is what it shows, so a new score is a new address. */
export function reportPicture(domain: string, says: { score: number; band: string } | null): SharePicture {
  return {
    url: `${SHARE_CARD_PATH}/scan/${encodeURIComponent(domain)}?v=${says === null ? pictureVersion() : pictureVersion(says.score, says.band)}`,
    alt: copy("meta.report.og.alt", { domain }),
  };
}
