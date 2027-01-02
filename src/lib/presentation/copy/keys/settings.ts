// BUILD §4.7 — Settings' sentences.
//
// Three read as lower-case fragments because that is how the spec prints them
// ("changing this rebuilds …", "cancelling keeps …", "add/remove"); they are
// left exactly as printed rather than sentence-cased.
import type { CopyPartition } from "../registry.ts";

export const SETTINGS_COPY = Object.freeze({

  // ── One control word, several positions ────────────────────────────────
  // S18 draws one word for the act beside the market, the domain, the publish
  // time and the time zone, so one key serves every position.
  "settings.change": "Change",
  // The other two words the field Edit opens needs: what the button does is the same act on the
  // domain and on the category, so it is one word each and not two per control. Leaving a field is
  // offered because opening one must be undoable: a customer who presses Edit to look must not have
  // to save to get out.
  "settings.save": "Save",
  "settings.cancel-edit": "Cancel",

  // SPEC §4 — "every Settings change confirms or refuses in words on screen". One pair of sentences
  // for every card: it is stored, and when it starts to matter.
  // Two "saved" sentences and not one with a `{when}` slot, because the two answers are different
  // facts: the time to stop a page, the zone, the switch, the mail switches and the never-claim
  // list all bite the moment they are written, and the publish time bites on the next page that
  // goes out.
  "settings.answer.saved": "Saved. It takes effect straight away.",
  "settings.answer.saved-window": "Saved. Pages already waiting still go live at their planned time.",
  "settings.answer.saved-next-page": "Saved. Pages we write from now on go live at the new time.",
  "settings.answer.saved-facts": "Saved. New pages follow it, and our next Monday check looks for live pages to correct.",
  "settings.answer.refused": "That didn’t save, so nothing changed. Try again.",
  /** A tab opened under another account, said once it has loaded again. */
  "settings.answer.other-account": "You’re now signed in as {email}, so this page shows that account. Anything you hadn’t saved here is gone.",
  /** A press whose request never came back — the network or the server failed, not a refusal. */
  "settings.answer.could-not-ask": "This wasn’t saved. Check your connection and press again.",
  // The badge on the card where the last change was stored: a customer who looked away from the
  // toast still sees that the card is saved.
  "settings.answer.saved-badge": "Saved",

  // ── Your market ────────────────────────────────────────────────────────
  /* ── Your business (SPEC §7) ────────────────────────
   * **Nothing here names a field the crawl does not store.** Each group's head is the label for one
   * stored field, and a field the site was not read for has no group on the screen at all rather
   * than an empty one — so there is no "not measured" sentence per field, only the one for a
   * profile nobody has read. */
  "settings.business.lead": "Change any line. Your next page follows it.",
  "settings.business.unread": "We haven’t read your website yet. You can fill in any line yourself.",
  "settings.business.products": "What you sell",
  "settings.business.claims": "What you promise",
  "settings.business.audienceTerms": "Who you serve",
  "settings.business.vocabulary": "Words you use",

  // The controls. `remove` is an icon-only button's accessible name, which names the item it removes.
  "settings.business.add": "Add",
  "settings.business.add.label": "Add to {group}",
  "settings.business.remove": "Remove {item}",

  // Facts we can quote.
  "settings.business.facts.title": "Facts we can quote",
  "settings.business.facts.lead": "Word for word, each linked to where we read it.",
  // How many of the site's pages carry the passage. Two keys, because the
  // unit is a word with a plural and "1 pages" is not a sentence the
  // product says.
  "settings.business.facts.quote": "“{passage}”",
  "settings.business.facts.pages": "· on {count} pages",
  "settings.business.facts.switch-off": "Don’t Quote This",
  "settings.business.facts.switch-on": "Quote This Again",
  "settings.business.facts.off": "Off",
  "settings.business.facts.none": "No page of your site has given us a fact to quote yet.",

  // The last read, and the way to ask for another. The action is `readAgainAction`'s. One setting line and its dialog: *Change* is named for its
  // line, a list shows two and how many more.
  "settings.change.name": "Change {label}",
  "settings.close": "Close",
  "settings.show": "Show",
  "settings.show.name": "Show {label}",
  "settings.none": "None",
  "settings.pages.one": "1 page",
  "settings.pages.count": "{count} pages",
  "settings.line.empty": "Nothing read yet",
  "settings.line.empty.added": "Nothing added yet",
  "settings.line.more": "+{n}",
  "settings.dialog.add.placeholder": "Add one",
  "settings.business.read-at": "Last read {on}",
  "settings.business.read-never": "Not read yet",
  "settings.business.read-line": "Last read {on} · {count} pages",
  // The badge on a line the business gave.
  "settings.knowledge.from-you": "You told us",
  "settings.business.read-again": "Read My Site Again Now",
  "settings.business.reading-again": "We’re reading your pages again, and Last read shows when it’s done. Pages you added since our last check are read on {date}.",
  "settings.business.read-again.failed": "We couldn’t read your website this time. Check that it opens, then try again after {time}.",
  "settings.business.read-again.next": "You can read your site again after {time}.",

  // ── The tab bar: Market · Pages · Account. Account reuses `settings.account.title`.
  "settings.tabs.label": "Settings sections",
  "settings.tab.market": "Market",
  "settings.tab.pages": "Pages",
  "settings.market.business-link": "Your name, hours and what you offer are in Your Business.",

  // The founder's own Google account, drawn in Settings and on setup's Connect from these same keys.
  "settings.google.label": "Google Search Console",
  "settings.google.lead": "It’s Google’s free record of the searches that show your website. We use it to help choose your pages.",
  "settings.google.access": "We can only read it, never change it. We use the figures for {domain} only.",
  "settings.google.open": "Connect",
  "settings.google.connect": "Connect with Google",
  "settings.google.another": "Try Another Google Account",
  "settings.google.again": "Connect Again",
  "settings.google.state.none": "Not connected",
  "settings.google.state.connected": "Connected",
  "settings.google.state.choose": "One step left",
  "settings.google.state.ended": "Access ended",
  "settings.google.choose": "Choose your website to finish. We read no searches until you do.",
  "settings.google.choose.gone": "The one we read before no longer fits, or has left your Google account. Choose again to finish.",
  "settings.google.choose.loading": "Loading your list",
  "settings.google.choose.open": "Choose Website",
  "settings.google.choose.label": "Choose your website",
  "settings.google.choose.save": "Use This Website",
  "settings.google.choose.other": "You can’t choose this one: its searches are another website’s.",
  "settings.google.choose.part": "You can’t choose this one: it covers only part of your website.",
  "settings.google.choose.unverified": "You can’t choose this one: Google doesn’t show its searches to this account.",
  "settings.google.choose.www": "Google counts your website with and without “www” separately. Open your website, copy its address, and choose the one that matches.",
  "settings.google.choose.refused": "That wasn’t saved. Reload the page and choose again.",
  "settings.google.chosen": "We read {name}.",
  "settings.google.unreached": "We couldn’t reach Google just now. Reload the page to try again.",
  "settings.google.connected": "Connected. We use it from our next check on {date}.",
  "settings.google.read": "Last read {date}. Next check {next}.",
  "settings.google.no-match": "That Google account doesn’t have {domain}. Ask whoever built your website which account they used.",
  "settings.google.empty": "That Google account has no websites in Search Console. You don’t need one: we carry on without it.",
  "settings.google.declined": "You didn’t give access, so it isn’t connected. Everything else carries on.",
  "settings.google.failed": "We couldn’t reach Google, so it isn’t connected. Try again in a minute.",
  "settings.google.ended": "We had no access at our check on {date}. Your pages carry on without it.",
  "settings.google.unread": "Not measured on {date}: Google didn’t answer. We try again on {next}.",
  "settings.google.disconnect.line": "Disconnecting deletes our access. Your pages and your plan stay as they are.",
  "settings.google.disconnect": "Disconnect {name}",
  "settings.google.disconnected": "Disconnected. We deleted our access.",
  "settings.google.disconnect.refused": "That didn’t work, so you’re still connected. Try again.",
  "settings.profile.label": "Google Business Profile",
  "settings.profile.lead": "Your free listing on Google Maps and Search. We use it to suggest your hours, area and services.",
  "settings.profile.access": "Google will ask you to let us manage your profile. It offers no view-only choice.",
  "settings.profile.access.ours": "We only read it, and never change it. We keep only what you save in Your Business.",
  "settings.profile.connected": "Connected. Anything it adds is in Your Business, for you to save.",
  "settings.profile.read": "Last read {date}. We read it when you open Your Business.",
  "settings.profile.choose": "Choose your profile to finish. We use nothing from it until you do.",
  "settings.profile.choose.open": "Choose Profile",
  "settings.profile.choose.label": "Choose your business",
  "settings.profile.choose.save": "Use This Profile",
  "settings.profile.empty": "That Google account has no Business Profile. You don’t need one: we carry on without it.",
  "settings.profile.disconnect.line": "Disconnecting deletes our access. What you saved in Your Business stays.",

  "settings.market.domain": "Your website",
  "settings.market.your-market": "Your market",
  // What a pass reads for this market, from the same stored rows the Competitors tab reads. A
  // category change is checked at once, one change in 7 days.
  "settings.market.consequence.market": "Read from your site. Change it if it isn’t right.",
  "settings.market.remeasuring": "Saved. We’re checking your market again now.",
  // One change in 7 days is measured at once; a later one names Monday's check.
  "settings.market.category.starts-now": "Saving a new market starts a new check, at most one in 7 days.",
  "settings.market.category.unchanged": "Saved. That’s your current market, so nothing changed.",
  "settings.market.category.cleared": "Saved. We’ll use the market we read from your site.",
  "settings.market.domain.starts-now": "Saving a new website starts a new check, at most one in 7 days.",
  "settings.market.domain.unchanged": "Saved. That’s your current website, so nothing changed.",
  "settings.market.where": "Where you sell",
  "settings.market.where.lead": "A change here starts one new check. Another within seven days waits for Monday’s check.",
  "settings.market.where.country": "Country",
  "settings.market.where.pages": "Language of your pages",
  "settings.market.where.language": "Pages in {language}",
  "settings.market.where.results": "Older results stay, with their dates. Pages already live keep their language.",
  "settings.market.place.none": "Nationwide or online",
  "settings.market.place.unchanged": "Saved. That’s your current answer, so nothing changed.",
  "settings.market.place.unplaced": "We couldn’t place this town, so results are for the whole country. Change it to one town and its state or region.",
  "settings.market.place.refused": "That isn’t the name of a city or area, so it wasn’t saved. Type a name, like Austin, TX, not a ZIP code or postcode.",
  "settings.market.not-measured-yet": "Saved. The results you see are from before this change.",
  "settings.market.saved.running": "Saved. If the check already running misses this change, another starts right after it.",
  "settings.market.saved.moved": "Saved, and we check your new website next. Your line to paste has changed: find it on Overview.",
  "settings.market.saved.monday": "Saved, and we check it on {date}. We check one change in any 7 days.",
  "settings.market.saved.moved-monday": "Saved, and we check your new website on {date}. Your line to paste has changed: find it on Overview.",
  "settings.market.next": "Next check {date}",
  // `saveDomain` answers `unreachable` for a value that is
  // not a registrable domain and for one that does not resolve — one refusal, because the
  // customer's remedy is the same either way. A category save has no refusal: any non-empty string
  // is a market somebody could be measured in.
  "settings.market.refused.unreachable": "We can’t reach that website, so it wasn’t saved. Check the spelling.",
  // Setup says the other two sentences of this refusal.
  "settings.market.refused.held.yours": "If it’s yours, sign in with its email, not the one you’re signed in with.",
  // The locale, after setup.
  "settings.locale.refused": "We don’t cover that country in that language, so it wasn’t saved.",

  // ── Competitors ────────────────────────────────────────────────────────
  "settings.market.overridden": "This is the market you set. We use it until you change it.",
  "settings.competitors.concluded": "Found in your market. Remove or add any.",
  "settings.competitors.overridden": "These are the competitors you set. ReachKit keeps your list as it is.",
  "settings.competitors.title": "Competitors",
  // The head count. A key and not a slash written in code: "of" is a word, and a word the product
  // speaks is a key. Both numerals are slots, so the cap comes from `BATTERY.COMPETITORS_MAX`.
  "settings.competitors.count": "{taken} of {max}",
  // The add field's own name, apart from the card's heading.
  "settings.competitors.add-label": "Add a competitor",
  // An empty rival set is a state the product designed (§2.5), not a blank: the line takes no slot,
  // because there is no date and no change to name — only that comparison begins when a rival is
  // added.
  "settings.competitors.placeholder": "competitor.com",
  // One card per competitor: who found it, and its figures from the Competitors tab's readers.
  "settings.competitors.added": "Added by you",
  "settings.competitors.google": "On Google’s first page",
  "settings.competitors.ai": "In AI answers",
  "settings.competitors.figure": "{n} of {of}",
  "settings.competitors.not-measured": "not checked yet",
  "settings.competitors.measured-from": "First check {date}",
  "settings.competitors.you": "You",
  "settings.competitors.full": "You can follow up to {max} competitors. Remove one to add another.",
  "settings.competitors.row": "On Google’s first page {google} · In AI answers to your market’s questions {ai}",
  "settings.competitors.you.line": "You, for comparison: on Google’s first page {google} · AI answers to your market’s questions {ai}",
  "settings.competitors.leaders": "Market leaders, far larger than you: {names}.",
  // The weekday is the weekly pass's own, read off the next check, never written in.
  "settings.competitors.checked": "Checked every {day}: {searches} searches, {questions} questions to AI. Next check {date}.",
  "settings.competitors.none-yet": "No competitors yet. Comparison begins when you add one.",
  // `addRival`'s own five refusals, one sentence each. The rules are `setup/rivals.ts`'s but the
  // sentences are this screen's: `setup.competitors.refused.*` speaks to a founder part-way through
  // setup. The map over them is total, so a sixth refusal in the engine is a compile error rather
  // than a refusal that says nothing.
  // A save that stopped part way: said alone, or after the line that says why.
  "settings.competitors.part-saved": "Only part of your change is saved. Press Save again to finish.",
  "settings.competitors.refused.not-a-domain": "Enter a web address, like competitor.com.",
  "settings.competitors.refused.does-not-resolve": "We can’t find a website at that address. Check the spelling.",
  "settings.competitors.refused.own-domain": "That’s your own website.",
  "settings.competitors.refused.already-present": "That site is already on your list.",
  "settings.competitors.refused.set-full": "Your list is full. Remove a competitor before adding another.",

  // ── Publishing ─────────────────────────────────────────────────────────
  "settings.publishing.title": "Publishing",
  // SPEC §7: screens say *Stop this page*. The key keeps the internal word: the mechanism, the
  // column and the stepper are still the veto window.
  "settings.publishing.veto": "Time to stop a page",
  // The stepper's value, in whole days. A key rather than a symbol appended in code, because the
  // word has a plural and a plural is the product speaking; the count is the slot. Two keys and not
  // one with a rule: this registry interpolates, it does not pluralise.
  "settings.publishing.veto.one-day": "{days} day",
  "settings.publishing.veto.days": "{days} days",
  /** The stepper draws lucide Minus and Plus; its buttons are named in words, in the setting's own wording. */
  "settings.publishing.veto.less.label": "One day less",
  "settings.publishing.veto.more.label": "One day more",
  "settings.publishing.publish-time": "Publish time",
  "settings.publishing.time-zone": "Time zone",
  "settings.publishing.destinations": "Where pages go live",
  "settings.publishing.saving": "Saving…",
  "settings.publishing.time.note": "Pages we write from now on go live at the new time.",
  "settings.publishing.veto.note": "Each page is usually written this long before it goes live.",
  "settings.publishing.flow.none": "Each page is usually written {window} before it goes live at {time}.",
  "settings.publishing.on.lead": "On. A page goes live on each planned day.",
  "settings.publishing.off.lead": "Paused: no page goes live until you turn publishing on. Your pages are kept.",
  "settings.publishing.flow.title": "How each page goes out",
  "settings.publishing.flow.written": "Written",
  "settings.publishing.flow.window": "Up to {window} to edit or stop it",
  "settings.publishing.flow.window.note": "From This Week",
  "settings.publishing.flow.live": "Goes live",
  "settings.publishing.where.same": "Your website stays as it is.",


  // Three health states; health is a state, never an error, so none reads as a failure.
  "settings.destination.hosted": "Hosted",
  "settings.destination.health.ok": "ok",
  "settings.destination.health.expired": "expired",
  "settings.destination.health.error": "error",

  // ── The customer's own subdomain (SPEC §5) ───────
  // These are not `settings.destination.health.*` renamed. Health is what the destination's end can
  // be seen to be; these say whether the customer's own record has resolved yet, and a destination
  // can be perfectly healthy with a record nobody has pointed.
  "settings.destination.hostname.live": "Live",
  "settings.destination.hostname.waiting": "Not connected yet",

  // ── Check connection ────────────
  // The founder's own press, beside the CNAME record on `/setup` and in Settings. Three answers the
  // screen must not fold into two — the domain list said live, the domain list said waiting, or
  // nothing could be asked — and the press inside the floor, which asked nothing and says when it
  // may.
  "settings.destination.check.button": "Check Connection Now",
  "settings.destination.check.live": "Connected. Your pages will publish to this address.",
  "settings.destination.check.could-not-ask": "We couldn’t check just now. Try again in a moment.",
  // A deployment with no verification bound: pressing again changes nothing, so this line never
  // says to try again, and it is ReachKit's to fix, not the founder's DNS. It is the second step's
  // line only, under the public DNS answer, and says what that answer confirmed: `not-configured`
  // where the record points here, `not-configured.unconfirmed` where it does not, or could not be
  // read.
  "settings.destination.check.not-configured": "Your line is in place. We finish the secure connection, with nothing more for you to do.",
  "settings.destination.check.not-configured.unconfirmed": "Once your line points to the right place, we finish the rest.",
  // The press's first step: what public DNS says about the record, before any vendor is asked.
  // `{target}` is where the record points instead — a host name, or an address where a proxy
  // answers.
  "settings.destination.check.dns.points-here": "Line found, pointing to the right place.",
  "settings.destination.check.dns.proxied": "Cloudflare’s proxy hides your line from us. Set Proxy status to DNS only, the grey cloud.",
  "settings.destination.check.dns.points-elsewhere": "Your line points to {target}. Change it to the value shown above.",
  "settings.destination.check.dns.not-yet": "No line found yet.",
  "settings.destination.check.dns.doubled": "Your record has your domain in its name twice. Change the name to {name} and save.",
  "settings.destination.check.dns.unknown": "We couldn’t look up your line just now. Try again in a minute.",
  "settings.destination.check.refused.challenge": "Your line is right. Add this second one too; it proves the address is yours.",
  "settings.destination.check.refused.in-use": "Another site already uses {host}, so we can’t connect it. Write to {support} and we’ll help.",
  "settings.destination.check.wait": "Once it’s saved, you’re done. We check for it every hour.",
  /** `seconds` is how long until the press may ask again, as a whole number, counting down on
   * screen. The registry does not pluralise, so the number stands after a colon. */
  "settings.destination.check.too-soon": "We last checked at {time}, and the answer above is that check. You can check again in {seconds} seconds.",

  // ── Notifications ──────────────────────────────────────────────────────
  // One key per `stoppable: 'toggle'` row of `MAIL_KINDS`, named by the row's
  // own key, which is the word §12 prints for that mail. The panel projects
  // its rows from the register (never from a hand-written three), so a fourth
  // stoppable kind arrives as a missing-key compile error rather than as a
  // mail a customer cannot stop.
  "settings.notifications.title": "Mail",
  "settings.notifications.draft-ready": "A page is ready",
  // Under the switch while it is off: turning the mail off never holds a page. "This week" is the link to the calendar.
  "settings.notifications.draft-ready.off": "Pages still go live on their day. You can stop them from This week.",
  "settings.notifications.published": "When your first page goes live",
  "settings.notifications.weekly": "Monday mail",
  // The card's lead and each row's line. No send time.
  "settings.notifications.to": "Sent to {email}",
  "settings.notifications.weekly.note": "Mondays. What went live, how your pages are doing, and the next {days} pages.",
  "settings.notifications.draft-ready.note": "One mail per page, once it’s written, until your first Monday mail. Turn on to keep getting them.",
  "settings.notifications.none": "You get no ReachKit mail except sign-in and account mail. Pages still go live on their day.",

  // ── Billing ────────────────────────────────────────────────────────────
  // Every word here names a value or a destination; not one of them is a figure. The values
  // rendered beside these words are read from Stripe's own surface and carry that provenance in the
  // model (`billing.ts`); ReachKit computes none of them.
  "settings.billing.title": "Billing",
  // The plan's state, one pill per `PlanState`: there is one plan, so the pill names the state.
  "settings.billing.active": "Active",
  "settings.billing.cancelled": "Cancelled",
  "settings.billing.ended": "Ended",
  "settings.billing.ended.line": "Your account, site and settings are saved. Start Again and we publish up to {weekPages} new pages a week.",
  "settings.billing.ended.pages": "Your pages go offline on {date}. Start Again before then and they stay live.",
  "settings.billing.ended.pages.past": "Your pages went offline on {date}. Start Again and they come back.",
  "settings.billing.cancelled.pages": "Your pages go offline on {date}. Resume and they stay live.",
  "settings.billing.start": "Start Again for {price}",
  "settings.billing.start.unpriced": "Start Again",
  "settings.billing.payment-failed": "Your last payment didn’t go through.",
  "settings.billing.pay": "Pay in Stripe",
  "settings.billing.next-invoice": "Next invoice",
  "settings.billing.access-until": "Access until",
  "settings.billing.status": "Status",
  "settings.billing.plan": "Plan",
  "settings.billing.site": "Website",
  "settings.billing.name": "Your name",
  "settings.billing.name.first": "{name}, {first} for the first year",
  "settings.billing.name.until": "{name}, paid until {date}",
  "settings.billing.name.next": "Then {later} a year at today’s price, charged up to {days} days early.",
  "settings.billing.billed": "Billed in euros. Cancel any time, and it all runs until the period ends.",
  // One control, because there is one destination. The control says where it goes, and the line
  // under it says what is there: §4.7's own three, `Update card`, `invoices`, `Cancel plan`.
  "settings.billing.manage": "Manage Billing in Stripe",
  "settings.billing.manage.note": "Update your card, download invoices, or cancel.",
  "settings.billing.resume": "Resume My Subscription",
  // Billing cannot be reached, they may try again, and one way to reach a person. Three statements,
  // so three keys: a single key would let the second and third be lost by writing the first. Drawn
  // only when a customer has pressed a billing control and Stripe refused.
  "settings.billing.unreachable": "Billing didn’t load. Your subscription hasn’t changed.",
  "settings.billing.try-again": "Try again in a moment.",
  /** A plan resumed in place. */
  "settings.billing.resumed": "Your subscription is running again.",
  "settings.billing.reach-a-person": "Or write to hello@reachkit.app.",


  // The cancel route. {control} is filled from `settings.billing.manage`, so the line names the
  // card's real button.
  "settings.billing.route": "Reply to any ReachKit email or use {control}.",

  "settings.month.title": "This Month",
  "settings.month.period": "{from} to {to}.",
  "settings.month.live": "pages went live",
  "settings.month.asked": "checks on Google and in AI answers",
  // Only where the AI questions were not checked, so the tile's figure is never read as including them.
  "settings.month.asked.split.unmeasured": "AI answers weren’t checked this month.",
  "settings.month.not-measured": "not checked",
  "settings.month.first": "Your first page goes live {when}.",
  "settings.month.unread": "This month didn’t load. Your subscription is unaffected.",

  // ── Account ────────────────────────────────────────────────────────────
  "settings.account.title": "Account",
  "settings.account.name": "Name",
  "settings.account.email": "Email",
  "settings.account.change-email": "Change Email",
  "settings.account.sign-out": "Sign Out",
  // §4.7 names a "magic-link note" and prints no note; nothing else in the
  // spec writes one, so the words are the owner's.
  "settings.account.magic-link": "You sign in with a link sent here. No password.",

  // Identity returns the *key* for each answer (`beginEmailChange`'s `lineKey`, `accountCard`'s
  // `noteKeys`) and speaks no sentence.
  // The first says invoices follow the account's one address.
  // The next three are the three answers `beginEmailChange` can give. Three lines, not one with a
  // variable: they are three different facts about what happened, and a customer who is told the
  // wrong one will retype an address that was never the problem.
  "settings.account.invoices-elsewhere": "Invoices and receipts will go to the new address too.",
  "settings.account.email-sent": "We sent a link to your new address. Open it to finish the change.",
  "settings.account.email-in-use": "That address already belongs to a ReachKit account.",
  "settings.account.email-invalid": "That isn’t an address we can send to.",
  "settings.account.email-change-unavailable": "That didn’t work, so nothing changed. Try again in a minute.",

  // The four the pending-change state needs. Two of them are *labels on controls* — a field and a
  // button.
  // `email-pending-expires` interpolates the moment, formatted by the shell's one `formatDateTime`
  // in the site's own zone.
  "settings.account.new-email": "New email",
  "settings.account.email-pending": "Unconfirmed",
  "settings.account.email-pending-expires": "Open the link we sent before {at}, or nothing changes.",
  "settings.account.cancel-change": "Undo Change",
  // The export row. Two keys: this registry does not pluralise.
  "settings.account.pages": "Your pages",
  "settings.account.pages.count": "{pages} pages",
  "settings.account.pages.one": "1 page",

  // ── Your content ───────────────────────────────────────────────────────
  "settings.voice.title": "How Your Pages Sound",
  "settings.voice.never-claim": "Never say",
  "settings.voice.add-claim": "Add something your pages must never say",
  // The accessible name on a never-claim tag's ×, naming the claim it takes out.
  // The list is a filter and not a preference, and a draft that matches one is held and named back.
  "settings.voice.filter-note": "A page that says one of these doesn’t go live. We show you which one it matched.",
  /** The voice card's save control: the press that stores `settings.content.voice` (SPEC §5). */
  // SPEC §7: who speaks on the customer's pages.
  "settings.voice.writing.label": "Write as",
  "settings.voice.writing.ours": "Your business, as “we”",
  "settings.voice.writing.guide": "A neutral guide, naming your business",
  "settings.voice.writing.unset": "ReachKit chooses for each page",
  // Fixed example words, one set for every kind of business, never a model's output and never
  // presented as written for this customer.
  "settings.voice.lead": "In your own words. Every new page follows it.",
  "settings.voice.writing.ours.example": "“We answer every question the same day.”",
  "settings.voice.writing.guide.example": "“{business} answers every question the same day.”",
  "settings.voice.placeholder": "Plain and direct. Short sentences. We say “customers”, never “users”.",

  // The reason the three switches above it are safe to offer: the mail a customer cannot lose is
  // named, so turning all three off is a decision rather than a risk.
  "settings.notifications.always-on": "Sign-in and account mail can’t be switched off.",

  "settings.content.export": "Export Everything",
  // An export that cannot be produced is told in one written line and never handed over partial.
  // One line, whatever the reason: the four `ExportFailure` arms are an operator's fact, and naming
  // which one failed tells the customer nothing they can act on.
  "export.saved": "Your pages are downloaded.",
  "export.failed": "The export didn’t work, and nothing was sent. Try again in a minute.",
  "settings.content.voice": "Your note",


  // ── SPEC §7: "Content we already know about".
  // The site link map (SPEC §7).
  "settings.linkmap.head": "How Your Pages Link Your Site",
  "settings.linkmap.receiving": "Pages on your site we link to",
  "settings.linkmap.alone": "Pages that stand alone",
  "settings.linkmap.alone.in": "No other page links to it yet.",
  "settings.linkmap.alone.out": "It links to no page of yours.",
  "settings.linkmap.alone.both": "No other page links to it, and it links to none of yours.",
  "settings.linkmap.receiving.one": "Linked from 1 page",
  "settings.linkmap.note": "We choose and check these links. When a page goes live, we update older pages to link it.",
  "settings.linkmap.receiving.count": "Linked from {count} pages",
}) satisfies CopyPartition;
