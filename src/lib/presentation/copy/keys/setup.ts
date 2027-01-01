// BUILD §2.5, BUILD §4.3 — setup's sentences.
// **No sentence on this screen states how long anything takes**, neither the
// deep pass nor the founder's first page: no duration, estimate, countdown,
// clock or percentage.
//
// The two publishing *mode* names are not here: "Autopilot" and "Copilot" are
// `shell.publishing.mode.*` in `laws.ts`, which the app shell renders on every
// screen. One word, one key, both surfaces.
import type { CopyPartition } from "../registry.ts";

export const SETUP_COPY = Object.freeze({
  // ── The screen ──────────────────────────────────────────────────────
  /** The exception in one line: a founder whose account cannot be read is told so, and told they can
   * still reach Settings, cancel and export with setup unfinished. */
  /** A step whose request never came back. */
  "setup.refused.could-not-ask": "This step wasn’t saved. Check your connection and press again.",
  "setup.refused.signed-out": "You’ve been signed out, but your answers are still here. Sign in from a new tab, then press again.",
  "setup.refused.no-access": "We found no subscription on this account, so setup can’t start. You can still cancel or export in Settings.",
  // ── The two arms' own lines ───────────────
  "setup.address.assurance": "We check this site and put your pages live on it.",

  // ── The site address ──────────────────────────────────────
  "setup.address.label": "Your website",
  "setup.address.placeholder": "yourdomain.com",
  /** The line beside an address a completed report measured — shown to confirm or change, never
   * retyped. */
  "setup.address.change": "Change",
  "setup.address.refused.not-a-domain": "That isn’t a web address. Enter one like yourdomain.com.",
  /** It says the address cannot be reached, names one way to reach a person, and tells the founder
   * they can cancel without finishing setup. */
  "setup.address.refused.unreachable": "We can’t reach that website. Check the spelling, or write to hello@reachkit.app for help.",
  "setup.address.refused.held": "This website already has a ReachKit account. For another website, change the address above.",
  "setup.address.refused.held.yours": "If it’s yours, sign in with its email, not the one you just paid with.",
  "setup.address.refused.held.help": "Paid twice, or can’t get in? Write to hello@reachkit.app and we’ll help.",
  "setup.address.missing": "Enter your website to start.",

  // ── Destination ──────────────────────────────────────────
  // No mode pair and no mode title (SPEC §7): the card is headed with `settings.publishing.title`.
  /** One instruction, not a choice: a custom domain behind Cloudflare's proxy commonly fails its certificate. */
  "setup.destination.dnsProxy": "Set Proxy status to DNS only (the grey cloud). With the proxy on, the connection often fails.",

  // ── The DNS guide ─────────────────────
  // Per-provider steps beside the record, chosen from the nameserver lookup. `{zone}` is the domain
  // the record is added under, `{name}` exactly what goes in the provider's name field — the host
  // less its zone — and `{host}` the full name. Field labels and values are the provider's own
  // words as its dashboard prints them.
  "setup.destination.guide.copy": "Copy",
  "setup.destination.guide.copied": "Copied",
  "setup.destination.guide.open": "Open {provider}",
  "setup.destination.guide.full-name": "The full name of this record is {host}.",

  "setup.destination.guide.field.type": "Type",
  "setup.destination.guide.field.name": "Name",
  "setup.destination.guide.field.target": "Target",
  "setup.destination.guide.field.value": "Value",
  "setup.destination.guide.field.host": "Host",
  "setup.destination.guide.field.data": "Data",
  "setup.destination.guide.field.proxy-status": "Proxy status",
  "setup.destination.guide.field.ttl": "TTL",
  "setup.destination.guide.field.record-name": "Record name",
  "setup.destination.guide.field.record-type": "Record type",
  "setup.destination.guide.field.routing-policy": "Routing policy",
  "setup.destination.guide.field.host-name": "Host Name",
  "setup.destination.guide.field.points-to": "Points to",
  "setup.destination.guide.field.prefix-de": "Präfix",
  "setup.destination.guide.field.type-de": "Typ",
  "setup.destination.guide.field.value-de": "Wert",
  "setup.destination.guide.field.generic-name": "Name (or Host)",
  "setup.destination.guide.field.generic-target": "Target (or Value, Points to)",
  "setup.destination.guide.value.dns-only": "DNS only",
  "setup.destination.guide.value.auto": "Auto",
  "setup.destination.guide.value.automatic": "Automatic",
  "setup.destination.guide.value.simple-routing": "Simple routing",

  "setup.destination.guide.cloudflare.1": "Open the Cloudflare dashboard and choose {zone}.",
  "setup.destination.guide.cloudflare.2": "Go to DNS, then Records, and press Add record.",
  "setup.destination.guide.cloudflare.3": "Fill in the fields as shown. In Name, enter only {name}, and Cloudflare adds {zone}.",
  "setup.destination.guide.cloudflare.4": "Set Proxy status to DNS only, then press Save.",

  "setup.destination.guide.godaddy.1": "Sign in to GoDaddy, open {zone} from your domains and choose DNS.",
  "setup.destination.guide.godaddy.2": "Press Add New Record and choose CNAME as the type.",
  "setup.destination.guide.godaddy.3": "Fill in the fields as shown. In Name, enter only {name}, and GoDaddy adds {zone}.",
  "setup.destination.guide.godaddy.4": "Press Save.",

  "setup.destination.guide.namecheap.1": "Sign in to Namecheap, open Domain List and press Manage beside {zone}.",
  "setup.destination.guide.namecheap.2": "Open the Advanced DNS tab, press Add New Record and choose CNAME Record.",
  "setup.destination.guide.namecheap.3": "Fill in the fields as shown. In Host, enter only {name}, and Namecheap adds {zone}.",
  "setup.destination.guide.namecheap.4": "Press Save All Changes.",

  "setup.destination.guide.squarespace.1": "Sign in to Squarespace, open Domains and choose {zone}.",
  "setup.destination.guide.squarespace.2": "Open DNS, then DNS Settings, and under Custom Records press Add record.",
  "setup.destination.guide.squarespace.3": "Fill in the fields as shown. In Name, enter only {name}, not {host}.",
  "setup.destination.guide.squarespace.4": "Press Save.",

  "setup.destination.guide.route53.1": "Open Route 53 in the AWS console, choose Hosted zones and open {zone}.",
  "setup.destination.guide.route53.2": "Press Create record.",
  "setup.destination.guide.route53.3": "Fill in the fields as shown. In Record name, enter only {name}, and Route 53 shows {zone} after it.",
  "setup.destination.guide.route53.4": "Press Create records.",

  "setup.destination.guide.vercel.1": "Open the Vercel dashboard, go to Domains, choose {zone} and open DNS Records.",
  "setup.destination.guide.vercel.2": "Press Add record and fill in the fields as shown. In Name, enter only {name}, not {host}.",
  "setup.destination.guide.vercel.3": "Press Add record again to save it.",

  // Strato's dashboard is in German, so its buttons and fields are named as it prints them.
  "setup.destination.guide.strato.1": "Sign in to Strato and open Domains, then Domainverwaltung.",
  "setup.destination.guide.strato.2": "Press the gear beside {zone} and open the DNS tab.",
  "setup.destination.guide.strato.3": "Beside TXT- und CNAME-Records, choose verwalten, then add a record with the fields shown.",
  "setup.destination.guide.strato.4": "In Präfix, enter only {name}. Keep the dot at the end of Wert.",
  "setup.destination.guide.strato.5": "Press Einstellungen übernehmen to save.",

  "setup.destination.guide.ionos.1": "Sign in to IONOS, open Domains and choose {zone}.",
  "setup.destination.guide.ionos.2": "Open the DNS tab, press Add Record and choose CNAME.",
  "setup.destination.guide.ionos.3": "Fill in the fields as shown. In Host Name, enter only {name}, not {host}.",
  "setup.destination.guide.ionos.4": "Press Save.",

  "setup.destination.guide.generic.1": "Sign in where you manage {zone} and open its DNS records.",
  "setup.destination.guide.generic.2": "Add a CNAME record with the fields shown. In Name, enter {name}, or {host} if it asks for the full name.",
  "setup.destination.guide.generic.3": "Save the record. If your provider offers a proxy or forwarding for it, leave that off.",

  // ── The waiting screen ────────────────────────────────────
  "setup.waiting.head": "Your first page is coming",
  /** One line per stage of the pass. Which step is under way, in written
   *  words — never a bare spinner, and never how long. */
  // **Five keys, not the engine's six.** `_setup/stages.ts` holds which engine handles each row
  // covers.
  // The last two rows name work after the scan — §8's writing and §9's checking — which the
  // engine's handles do not reach, so they are drawn and never current.
  "setup.waiting.stage.measuring-your-market": "Checking your buyers and competitors",
  "setup.waiting.stage.sizing-your-rivals": "Comparing you with competitors",
  "setup.waiting.stage.finding-pages": "Finding pages worth writing",
  "setup.waiting.stage.writing-your-first-page": "Writing your first page",
  "setup.waiting.stage.checking-it": "Checking it against your facts",

  // ── The release notice ──────────────────────────────────
  // The one written sentence that travels with a founder into the app when their pass did not
  // finish clean. Projected from the current report every time it is asked for —
  // `src/lib/scan/deep/notice.ts` — so it stops being shown the moment a later pass makes it
  // untrue, with no flag stored and none to clear.
  // Neither declares a slot: turning the unmeasured parts' handles into a phrase would be composing
  // a sentence in code.

  /** The pass measured some of it. One sentence saying what could not be measured. */
  "setup.release.unmeasured": "We couldn’t check everything the first time. The next check, on {due}, fills in the rest.",
  /** The pass failed outright, or had not ended when the founder was released anyway. One sentence
   * saying the measurement did not complete — never that it found nothing, which is a different
   * fact with its own line (§7). */
  "setup.release.incomplete": "Your first check didn’t finish. The next check, on {due}, fills in the rest.",
  /** The pass read the market and found too few searches to plan a page from — a measurement, not a
   * failure. It points at the choice beside it, never at a week. */
  "setup.release.market-too-small": "We couldn’t find enough searches for your market to plan pages yet. Pick a broader market and we’ll check it.",
  /** The pass stopped on a ceiling before it finished reading the market. Not a market too small,
   * and nothing for the founder to change. */
  "setup.release.measuring": "We’re still checking your market. Your first pages follow on their own.",

  // The choice a thin market offers — two or three broader categories from the site's own profile,
  // and the founder's own words — and the two ways a press is refused.
  "setup.remeasure.suggested": "Broader markets to try",
  "setup.remeasure.own": "Or describe your market in your own words",
  "setup.remeasure.submit": "Check This Market",
  "setup.remeasure.refused.empty": "Type a market, or pick one of the suggestions.",
  "setup.remeasure.refused.running": "We’re already checking your market. Your pages follow when it’s done.",
  "setup.remeasure.refused.ended": "Your access has ended, so we can’t check your site or market. Press Start Again in Settings › Account.",
  /** A refusal after a stored change: `{line}` is the refusal's own sentence. */
  "setup.remeasure.saved": "Saved. {line}",

  // ── The two steps (SPEC §5) ──────────────────────
  /** The one-word labels under the step bars. */
  "setup.step.site": "Site",
  "setup.step.publishing": "Connect",

  "setup.step.time": "One quick check, then one record to add, three short fields to copy.",

  /** Beside `offer.setup.help.all`, on both steps. */
  "setup.help.where": "Not sure where? It’s the company that bills you for your web address.",

  "setup.step.site.question": "Is This Your Business?",

  /** The same two where the account holds no website yet. */
  "setup.step.site.question.empty": "What’s Your Website?",
  "setup.step.site.line.empty": "That’s all we need. We read the rest from it.",

  "setup.step.site.line": "We write every page from this site. Fix anything wrong.",
  /** No hour: each site sets its own publish time. */
  "setup.step.publishing.line": "Connect once. Every page after goes live by itself.",

  "setup.continue": "Save and Continue",

  /** The pass's step and when the pass began, on the founder's clock: `{step}` is the step's own line. */
  "setup.pass.started": "{step} · started {time}",

  // ── After setup: the week that needs nothing more ──────────────────
  "setup.next.after": "After This, Nothing to Do",

  // SPEC §5: the founder's questions. `buyers`, `edge` and `asked` are no longer asked; an answer given to one still shows.
  "setup.business.question.buyers": "Who buys from you, and why?",
  "setup.business.question.edge": "What do you do that your competitors don’t?",
  "setup.business.question.asked": "What do buyers ask before they buy?",
  "setup.business.question.byline": "Your name and one line about you, shown on your pages as the writer",

  // ── SPEC §5: the DNS record as its own step after setup.
  /** Links to Settings › Market, where the website is changed. */
  "setup.connect.wrong-site": "Not your website? Change it",
  "setup.connect.title": "Connect Your Website",
  // The two ways onward. Neither is a lesser path, and the note under them says so.
  "setup.connect.later": "Do This Later",
  "setup.connect.onward.live": "Connected. Go to Your Overview",
  "setup.connect.skipping": "We’ll email you a reminder. Your first page waits for it.",

  // The record to add, headed by the company the domain's nameservers name; `.unknown` where they name none we know.
  "setup.connect.record.title": "Add This at {provider}",
  "setup.connect.record.title.unknown": "Add This Where You Manage {domain}",
  /** A record already there, pointing elsewhere, being secured, or live before and broken now. */
  "setup.connect.record.title.check": "Check This at {provider}",
  "setup.connect.record.title.check.unknown": "Check This Where You Manage {domain}",
  "setup.connect.safe": "This adds one new address, {host}. Your website and your email stay as they are.",
  "setup.connect.wait": "Most changes show within an hour. Some take up to two days.",
  /** Only once the address is saved, as nothing checks it before. */
  "setup.connect.wait.close": "You can close this page: we check every hour and email you when it’s connected.",
  /** A copy button's name: `{field}` is the row's own label. */
  "setup.connect.record.copy": "Copy {field}",
  "setup.connect.copied.sr": "{field} copied",
  "setup.connect.steps": "Show the Steps",
  /** Above the steps, which add a record, where one is already there. */
  "setup.connect.steps.check": "If a record named {name} is already there, edit it to match. Add one only if it’s missing.",
  // Sending the steps to whoever runs the address; optional, and the address typed is never kept.
  "setup.connect.send.label": "Email these steps to your web person, or to yourself",
  "setup.connect.send.action": "Send",
  "setup.connect.send.sent": "Sent. We check every hour and email you when it’s connected.",
  /** An address that was live before: the connected mail goes once, so none is promised. */
  "setup.connect.send.sent.again": "Sent. We check every hour.",
  "setup.connect.send.limited": "You’ve sent this as often as you can today. Try again tomorrow.",
  "setup.connect.send.invalid": "Enter an email address.",
  "setup.connect.send.failed": "We couldn’t send it just now. Try again in a minute.",

  // The press and its answer on this screen.
  "setup.connect.connected": "Connected. Your first page goes live by itself, with nothing more to do.",
  "setup.connect.connected.first": "Connected: “{title}” goes live {at}. Edit or stop it until then.",

  // The week after setup, with the site's own publish time, as plate F7 draws it.
  "setup.connect.week.1": "Every Monday we plan your week: up to {weekPages} new pages.",
  "setup.connect.week.2": "After your first page, each goes live at {time} on its day, by itself.",
  "setup.connect.week.3": "You can edit or stop any page first. You never have to.",

  // The optional card under the week's: a row a Google connection, whose Connect opens Settings' own dialog.
  "setup.google.title": "Already on Google?",
  "setup.google.optional": "This is optional, and your pages don’t wait for it. You can connect later in Settings › Market.",

  // SPEC §6: the site step's one question — where the site's buyers are and the language they
  // search in, filled with what was read of the site.
  "setup.locale.label": "Where your buyers are",
  "setup.locale.option": "{country} · {language}",
  /** The question where nothing is read yet: the first pass reads the home page. */
  "setup.locale.unread": "We’ll read this from your website",
  "setup.place.label": "City or area you serve",
  "setup.place.note": "Type your city or area and pick it from the list. If you sell everywhere, pick “Nationwide or online”.",
  /** Heard, not seen, as the list under the field fills. */
  "setup.place.found": "Places listed: {n}. Use the arrow keys to choose one.",
  /** While a country's towns are first read. */
  "setup.place.finding": "Finding towns…",
  "setup.place.unlisted": "Not on our list. You can still save it as you typed it.",
  /** The note while no country is chosen. */
  "setup.place.note.no-country": "Choose a country above to see its towns here. Or leave this empty, and we’ll read it from your website.",
  "setup.locale.note": "Your pages are written in this language.",
}) satisfies CopyPartition;
