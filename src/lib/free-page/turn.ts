// The website's side of the free page's one switch, `FREE_PAGE.open`: each sentence that sold the free scan, with the one said instead.
// It reads no session, so a static page stays static.
import { FREE_PAGE } from "@/lib/config/constants";
import { copy, type CopyKey } from "@/lib/presentation/copy";

export const flowOpen = (): boolean => FREE_PAGE.open;

/** An article's own words, which are no copy key: as they stand, and once the flow is open. */
export const turnedTo = <T>(closed: T, open: T): T => (flowOpen() ? open : closed);

const TURNS = {
  "landing.submit.label": "flow.site.button",
  "landing.hero.offer.free": "turn.hero.free",
  "landing.hero.offer.quick": "turn.hero.quick",
  "landing.hero.assurance": "flow.site.under",
  "offer.banner.standing": "turn.banner",
  "offer.free": "turn.free",
  "pricing.scan.first": "turn.first",
  "offer.bonus.video": "turn.bonus.video",
  "offer.bonus.video.line": "turn.bonus.video.line",
  "landing.faq.trial.a": "turn.trial",
  "removal.line.removed": "turn.removed",
  "control.scan-another": "flow.site.button",
  "ask.score.start": "turn.start",
  "signin.new": "turn.signin",
  "gone.line": "turn.gone",
  "gallery.list.heading": "turn.gallery.list",
  "gallery.empty.heading": "turn.gallery.heading",
  "gallery.empty.body": "turn.gallery.body",
  "gallery.empty.cta": "flow.site.button",
  "tools.scan.name": "turn.tools.name",
  "tools.scan.line": "flow.site.lead",
  "tools.next.heading": "flow.site.title",
  "tools.next.line": "flow.site.lead",
  "tools.next.small": "flow.site.under",
  "library.close.scans.them": "turn.scans.them",
  "library.close.scans.1.them": "turn.scans.once",
  "library.close.scans.3.them": "turn.scans.score",
  "landing.hero.proof.scanned.line": "turn.scanned",
  "report.reads-differently": "turn.report.stale",
  "report.locale.country-read-as": "turn.report.country",
  "legal.follow-ups.note": "turn.privacy.note",
  "legal.privacy.updated": "turn.legal.updated",
  "legal.terms.updated": "turn.legal.updated",
  "legal.terms.service.body": "turn.terms.service",
  "legal.terms.free.body": "turn.terms.free",
  "legal.privacy.scan.body": "legal.privacy.scan.turn.body",
  "legal.privacy.limited.body": "turn.privacy.limited",
  "legal.privacy.again.body": "legal.privacy.again.turn.body",
  "legal.privacy.email.body": "turn.privacy.email",
  "legal.privacy.marketing.body": "turn.privacy.marketing",
  "legal.privacy.kept.body": "legal.privacy.kept.turn.body",
} as const satisfies Partial<Record<CopyKey, CopyKey>>;

export const turnedKey = (key: keyof typeof TURNS): CopyKey => (flowOpen() ? TURNS[key] : key);

export const turned = (key: keyof typeof TURNS, vars?: Record<string, string | number>): string => copy(turnedKey(key), vars);
