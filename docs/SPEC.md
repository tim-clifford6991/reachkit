# ReachKit — MVP Specification

Anything not needed by one of the features below is out of scope (§11).
How a screen, page or mail looks and reads is `docs/DESIGN.md`; operating it is `docs/RUNBOOK.md`.
Every sentence a customer reads is a key in `src/lib/presentation/copy/keys/`, never `TODO(copy)`. Pinned numbers live in `src/lib/config/constants/`.
A row states one rule, once. How is the code's to say; who decided it is in git.

## §0 Goal, terms and what may stop a page

- **The goal.** Each customer gets content specific to their business, published every day, on its own topics, on what is rising in its market, or on what its competitors win. No customer day passes without a new page or a stated reason.
- **Every kind of customer.** Every rule holds for a plumber, a café, a shop, a SaaS company and a German bakery alike. No word list, threshold or prompt is tuned to one site.
- **Test site.** A real business's site ReachKit scans and test-writes, unpaid: nothing is published, mailed or sent to it. All share one 1,000¢ day. reachkit.app is not one.
- **Never a zero for not measured.** What was not read is said in words or as a dash, never 0, never last week's figure, and never an invented or `unknown` value.
- **Never-claim list.** What the customer told us not to say. No page, edit or restored page says it.
- **Visibility Score.** One 0–100 number on the free report only, from Readiness, Content and Presence (Google and AI). Without Readiness or Content there is no score.
- **Mention.** An AI answer that names the site's domain or brand as a whole word, or links a page it serves. A name others share counts only where the answer shows it means this business.
- **AI measure.** How many of 4 weeks' AI answers to the site's tracked questions mention it.
- **Market.** What the business is judged in, concluded from evidence; the founder may override it and never has to. Never "category" to a customer.
- **Competitor (code: rival).** One of 3–5 businesses doing the same job for the same searches, identified from evidence. One far larger is the market leader. A publisher, platform, directory, public body, school or job page is a source, never a competitor.
- **Search (code: question).** One of the twelve buyer searches a scan measures, by business fit first and demand second.
- **Tracked question.** One of at most 24 questions asked of AI for a site each week.
- **Business fit.** 0–3: 3 the product, its category or a decision to buy it; 2 a need of its buyer it knows from its work; 1 someone else's search; 0 no relation.
- **Knowledge base.** What the business sells and how, its hours, who it serves, how it differs, its proof and its buyers' questions.
- **Footprint.** The biggest search the site has proven it can rank for. It is never shown.

| name | block/warn | outcome protected | ruling |
|---|---|---|---|
| Stop: duplicate | block | A live or already-planned page answers the same question. | owner rulings 97–98, 2026-11-23 |
| Stop: not for this business | block | It is not a buyer's search for what the business sells: fit 0, another market, a job seeker, a firm's name alone, or no search at all. | owner rulings 97–98, 2026-11-23 |
| Stop: unsupported | block | It states a claim, name or figure, on safety and health too, that no stored source supports. A competitor's figure one of that competitor's sources holds is linked where certain, else warned. | owner rulings 97–98, 2026-11-23; 2027-01-01 |
| Stop: harm | block | The law, a platform's terms (hidden text, text addressed to a machine), a sensitive event, or the customer's no (stop, dismiss, never-claim, take-down). | owner rulings 97–98, 2026-11-23 |
| Stop: cap | block | A spend or volume cap: the week's 7 pages and 3 spares, one publish a day, one page until the customer's address is live, the kill switch, and the spend caps in `src/lib/config/constants/costs.ts`: the product's day (1,000¢ + 100¢ a paying site, the owner's sites as one), free work's day (500¢), a site's day (150¢) and week (75¢). Only the owner raises one. | owner D7, rulings 97–98, 102.4, 2026-11-24; 2026-12-23 |
| Rules rank, judgement reads meaning | warn | Every other rule only ranks or warns. Meaning is one model judgement per reason; code keeps the hard guarantees. | owner rulings 97–99, 2026-12-06 |
| Model tiers | warn | A step changes model only when the page scorecard shows it better, with its cost beside it. | owner, 2026-12-06 |
| Line caps | warn | A `lines` figure in `scripts/budgets.json` changes only with the ruling that allows it, dated in this row. | owner, 2026-12-18 |

## §1 Landing and marketing

**User gets** Start on every page, or one free ask: the free first page. One plan at the day's price. Cancel in one click. Privacy, terms and imprint one click from every public page.

| name | rule |
|---|---|
| Every control acts | A control on a public page acts or is not drawn. |
| Two prices | €49 a month for a checkout started by 15 January 2027, 23:59 UTC; €79 after it. Every surface, mail and the checkout itself read one phase, and say the price of a checkout started now. |
| 30-day money back | A buyer may ask for the first payment back in 30 days, less a bought name, once per business. Said beside every Start ask, in the FAQ, the Terms and Checkout; never on the banner or Billing; no result is ever "guaranteed". The owner refunds by hand (`docs/walk/refund.md`). |
| Founding places | The setup call, the video, two check-ins and direct email go to the first 20 live paid checkouts of the launch price, one per business. A place is never freed and 20 never raised. Only the site shows the count, and only when it was read. |
| The pace | The promise is "up to 7 new pages a week". Nothing says or implies one a day until the owner's digest shows 7 of 7 days kept two weeks running. |
| Only what it does today | Public pages state only what the product does today: a page goes live on its own, and the customer may edit or stop it first. |
| Every old address answers | An address an earlier ReachKit published answers 301 to today's page, or 410. A customer's page is never moved by it. |
| Website Setup opens by a switch | Visitors with no website start alone only while the `website_setup` switch is open. It is closed until the owner opens it (`docs/RUNBOOK.md` §4); until then only a start we make goes on to payment. |

## §2 The free first page

**User gets** One finished page for their business, with no account. A report made before this stays at its address, as it was.

| name | rule |
|---|---|
| A first page from a website | It answers one question their pages leave open, from their own facts, in English or German, for at most 45¢. Where the facts are too thin, we ask. A page that fails a check is never given. |
| The free first page | Open to any visitor: one a website, one an address, two a network a day; more wait. An address is shown only to its giver, and one that had its page is sent it, never shown it. Data goes after 12 months, or 30 days with no address, never while its account exists. The owner may make one for a contact: no mail, a link. |
| Old reports are only read | Nobody starts a scan. An old report opens as it was, in any spelling of its domain. A customer's own scans are private. |
| Tools, takedowns | The free tools have a daily limit. A site taken down on request shows a removal line, then 410, and gets no free page. |
| Fail closed | A limit, the day's spend or the takedown list that cannot be read refuses the free page. |
| A site that cannot be read | An error, a bot wall or an empty page is never read as the site: no score, competitor or invented number, and one line says why. |
| What a report says of itself | Every report with a figure says where Google was searched and when, and how sure the score is. A thin market is reported as it is. |
| One brief of the business | One stored reading says what it sells, who buys and why, and how it speaks. A line with no passage behind it reaches no page. The customer's own words win. A failed or thinner reading loses nothing. |
| Channel tag | Our own link's tag is kept to count what it led to. No cookie, never shown, never sent on. |

## §3 Pay and sign-in

**User gets** Stripe Checkout at the day's price. Card, invoices and cancel in Stripe's portal from Settings; Start Again there.

| name | rule |
|---|---|
| One price, and €29 for the site | The price of §1, tax included, no promotion code. With no website, €29 a month more, and the name's first year once. The list price may change with notice. A wrong price fails the build. |
| Checkout asks for card and email | Nothing else. With no website, email, business and place come first, kept 30 days. |
| Account from the payment | The payment opens the account and signs the payer in on `/setup`. Paying again revives an ended one; on a running or deleted one it buys nothing and says so. One customer a website; a second is refused, and the owner told if they paid. Only Settings changes the email. |
| Businesses only, month to month | We sell to businesses only, so the Terms carry no consumer withdrawal section. Cancel any time. A launch subscription stays €49 while it runs; a restart pays the day's price. Nothing is refunded but the money back (§1) and what the law gives. |
| Magic link only | No password or social sign-in. A link works once, for 24 hours. Every write refuses an ended session, and sign-out ends them all. |
| One answer for every address | Sign-in says the same to every address and tells no one who has an account. An address our mail cannot reach is told so at once, with the way to support. |
| Paid means no outstanding invoice | Only a paid invoice extends access; one still being collected keeps it 7 days. An unpaid account, or one that cannot be read, gets no scan, draft or publishing. Every billing number is Stripe's. |
| Cancel keeps the paid month | Cancel ends nothing early and names the date. Hosted pages stay up 30 days after that, and never stop before the notice has gone. The export stays for good. |
| Refund or dispute ends access | A refund of the last paid month, or any dispute, ends the subscription, access and paid work at once; any other refund ends nothing. The export and a bought name stay. The app refunds only for a name it could not buy or renew. |
| A name's year is paid first | The app buys or renews a name only once its year is paid: double the registry's price, rounded up, registered to the customer. One an account, 10 a day. Where it cannot: another as cheap, or after 7 days the first payment back and the plan ended. It renews in the name's last 30 days, only on a running paid plan, never by auto-renew; over €40 we ask first. |
| Delete | The customer types the words shown. It ends every subscription, takes the pages down and erases the account within 30 days. We keep invoices, refund records, their name and email, and any mail opt-out. A free report stays public until they ask us to remove it. |

## §4 Dashboard

**User gets** `/app` after sign-in: Overview, This week, Your Business, Settings. Overview opens with today's page, then four tiles, then the week. The head names the one page that needs them, where one does.

| name | rule |
|---|---|
| Stored rows only | A screen reads what is stored. Opening one buys and recomputes nothing. |
| A figure opens what it counts | Every figure opens exactly the items it counts. |
| One fixed number per tile | Pages Live, On Google (indexed or shown by Google), Read by AI (fetched to answer someone) and Visits mean the same for every customer at every age. |
| Visits are people | Visits counts people, those from AI apps included. Fetches, visits and mentions are never one number. |
| Headline numbers stay on healthy passes | A scan that failed its own health check is left out. With fewer than two healthy weeks there is a count and no trend. |
| Stopped means stopped | "ReachKit stopped its own work" is said only when it did, never for a weak scan or a small market. |
| A changed market is measured now | A website, market, country, language or area the founder changes is measured at once, one in 7 days; a second waits for Monday, and we say so. |
| The owner's screens | `/app/free-pages` and `/app/test-customer` are the owner's alone; the test customer is never counted, indexed or charged real money. No customer sees a cost, a vendor or our activity. |
| The live demo | It shows ReachKit's own account, read-only. Every other `/app` without a session goes to `/signin`. |

## §5 Onboarding

**User gets** Two steps after payment: Site, then Connect, one DNS record. Saving Site starts the first scan and the first page. With no website: the business, then the name's owner, then their homepage, which they put live.

| name | rule |
|---|---|
| Every answer can change later | Market, competitors and voice are read, never asked. What the customer gives or changes stands over any later read. |
| White-label hosted address | Pages live at `content.<customer-domain>` after one CNAME, or at the bare name the app buys. |
| Live only where the customer chose | No fallback address of ours. Until theirs is live only the first page is written, and it waits. |
| The customer puts their homepage live | With no website, we draw it from Your Business and mail that it is ready. They read it at `/setup/preview` and press *Put It Live*; it needs an offer, and a phone number or an address. They are reminded once after 3 days; the owner is told after 7, to call, and puts it live only on their word. Their pages wait for it. |
| The CNAME check | It answers live, waiting for DNS, or could not ask. An address once live stays up; where its record breaks, new pages wait and the customer is told. |
| Google connections | Search Console and Business Profile are each agreed to and ended alone. Nothing waits for them, and we only read. Ending one, or the account, deletes our access. No Bing Webmaster. |
| The first page never pads | The first draft is the free page they read, as stored, unless their website already has it; else the best ready topic. |
| The first week | The first scan readies the first page; the first Monday gives the dates their topics. |
| A stopped or failed first pass is measured again | Once, inside the caps. Until one finishes, the app says it still measures. |
| ReachKit identifies the market and rivals | They stand as read until the founder changes them in Settings. |
| The knowledge base | *Your Business* shows what their site says, each line theirs to change or remove; their own answers are facts. Phone and address reach the homepage, never an article. A Business Profile only suggests; nothing of it is stored until saved. |
| The knowledge read is bounded and polite | It honours `robots.txt` and a page limit. A page that could not be read keeps its last reading, less any number it no longer shows. |
| What the knowledge base never holds | Legal pages, navigation, marked examples or demos, or a sentence cut from its subject. |
| Never a fact off our own page | Facts come only from the customer's pages and edits, never a page ReachKit wrote. |

## §6 Weekly scan

**User gets** Every Monday, in their time zone: new AI answers and Google positions, what competitors did, a verdict on every published page, and the week's pages, or the reason there are none.

| name | rule |
|---|---|
| Local Monday | Due at 06:00 on the site's own Monday. A missed week stays due, and a measured week is bought once. |
| Weekly cap | The week's work fits the site's weekly cap (§0). Short of room, a step does less and says so. |
| Per-site daily cap | Checked before every paid call; an unreadable total refuses it. A scan that read nothing keeps the last report, and the owner is told once. |
| A week holds only its own reads | A figure is measured and dated that week, or is unmeasured. Only the keyword database's figures are monthly. |
| The owner's digest | One mail every morning: yesterday beside the week before, then what needs the owner. At once: a page that failed to publish, payment or sign-in down, an address not secure after 24 hours, a cap reached, a refund or dispute that needs a person, credit running out. |
| The market's name | The words buyers search, never a brand; the founder's own words are never replaced. A new market waits until two scans agree or the site says so plainly. |
| Thin markets widen, never pad | Short of searches, a scan looks wider, then tells the founder the market is too small. |
| Read my site again | One button on Your Business, once a day. It reads their website and buys no search; the week stays. |
| A site's country and language | English in the US, UK, Ireland, Australia and Canada; German or English in Germany, Austria and Switzerland; elsewhere the nearest, said so. A guess is marked and correctable. Pages are in the site's language, spelt as its country does; screens and mails are English. |
| A business is measured where it serves | One area, or none, on the site's own evidence that it serves it, never an address alone. Once set, only the founder changes it. |
| Tracked questions | At most 24 a site, asked weekly of ChatGPT and Google's AI Mode. None names the business or a competitor. The set changes slowly, so weeks compare. |
| The week's topics are one judgement | One judgement sees the business, the real numbers and the live pages, orders every open topic and gives each the reason the customer reads. A comparison sets the business against one competitor, never two against each other. An unjudged topic fills no day. A failed one changes nothing. |
| Where topics come from | What competitors win, what the buyer must solve or decide, the market's measured and rising searches, and what the site ranks for. Never another town or market, or a topic the customer refused. |
| Market changes | News becomes a topic only where two independent publishers reported it within 14 days and it changes what a buyer does. |
| One URL per question | Two topics are one where one page fully answers both, by meaning, never by shared words. A topic that repeats a live page, a page of the customer's or one they refused is held, and is asked again on its day. |
| Readiness holds only for harm | A topic is held only while it rests, a page of the site covers it, or its fit is 0 or unjudged. Demand, size and the kind of business in a top ten only rank it. |
| How long a topic rests | 28 days after *Stop This Page*; until the next Monday after a stop of ours. It goes for good only on a customer's stop of a live page or dismissal, a search off the business, or one a page of theirs answers. |
| Every page is judged each Monday | *Working*, *Climbing*, *Too early* or *Not moving*. A change is only against the last reading from the same source. |

## §7 Calendar and daily publish

**User gets** This week: each day's planned, ready, live or skipped page. The whole page to read, edit or stop before it goes live.

| name | rule |
|---|---|
| Autopilot only | A page is written, waits, then publishes. There is no approval, and nothing implies the customer must act. Before it is live they can only edit or stop it. The stop link in the mail needs no sign-in and works once. |
| The veto window | 24 hours by default, 1 to 7 days as the customer sets, never zero for a customer. It starts when the draft is ready and ends at the page's publish time; one ready later goes out that day. A fact change's pages share one window from the Monday mail. |
| One page a day | At most one publish a day a site, oldest date first. An unreadable count makes the page wait. |
| A page publishes on its day | At the customer's publish time (09:00 by default, in their time zone), once its window ends. A dated page never moves later. A first page goes live once its window ends and the site is connected. Every screen and mail says when. |
| Publish is one idempotent call | Publishing twice makes one page. One marked not to be indexed, or naming another address as its own, is refused. A dead link is unwrapped. A day later the page is checked as reachable, indexable and readable by AI. No publication row is ever deleted. |
| No preview host | Customer content is public only on their domain. A mail's or a lead's page on ours is never indexed. |
| The content standard | Every page is researched, sourced (below), as long as its type needs, and its title is backed by its body. One its facts cannot fill is written short. |
| About this business | Written for its buyer and the job they hire it for. The business is recommended once, plainly, last. |
| Answers deeply | The short answer first, then the reader's own case. A question another live page answers is linked. |
| Strong, recent sources | An outside fact comes from its owner or an independent checker. Two works by two owners answer the page's question; one is enough to compare the business, none for its own offer. Weak: search again, then a wider question, then *Stop: unsupported*. Newest first; an old time-sensitive one gives its date. |
| Honest | Nothing but sourced facts and a how-to's example, marked made up. A competitor's price only from its own pages. |
| Well presented | Each figure in a comparison table has its passage, date and tax as stated. Sources are listed and linked. The last line links where to act. |
| Title | The planned title stands. One with an unsourced figure becomes its search, never a stop. No year in it. |
| Every day has a new page | A page stopped by §0 ends its topic, never the day: the day takes the next spare, then the next ready topic, until a cap. An empty day keeps why. A customer's stop is not a missed day. Style never stops a page. |
| The week is committed on Monday | Seven topics, one a day, and three spares. A topic already shown stays unless the new one is better. Until the next Monday only the customer's stop changes it. |
| A page for what is new in the market | It tells one change: before and after, who is affected, what to do by when, linked to who made it. It takes the week's earliest dates. A disaster, death, crime, election or tragedy is never used. |
| Two pools of facts | A business fact comes from the customer's site or Your Business, exact in every figure, price, name and condition; a market fact word for word from a public page, linked. Every figure traces to one of them. A free offer is told only where their main pages make it. What is true of one buyer group or product is never told of another. A competitor's own page is read only for a page about it. With no business fact the page does not name the business. No other company's scan score is cited. |
| Edits | Saved as typed, then checked as a written page is. One that breaks a stopping rule is held, and the page says so; a warning never holds it. Nothing of ours rewrites a draft the customer edited. |
| No day is silent | Every date says how it ended and why. The owner is told once when a publish time passes with no page out, or a customer has no first page 2 hours after setup. |
| This week and a page's screen | A planned day says why it was chosen. Every written page opens as written. |
| Stop a live page, put it back | One press. Its address then answers 410 and leaves the sitemap, and its topic is never used again. Only the customer can put it back, for 7 days, at the same address. |
| A live page changes in these ways only | The customer's edit, a changed fact, our own price added to a comparison with one competitor, a link to a near page, a dead link removed, or new research, each a new version. New research runs once a page, only on the sites `RESEARCH_AGAIN_SITES` names, and never on a page Google holds or has shown. Nothing else retitles, moves, merges or removes one. Nothing of ours touches a page the customer edited, stopped or took down; a changed fact on one is only listed for them. An address that moved answers 301. |
| A fact the business changed | Each week a live page stating an old price, count, product or offer is corrected, in those words only; a price with an end date once it ends. The Monday mail tells the customer first, and one press stops it. A competitor's changed price is swapped only where a second read agrees. |
| The hosted blog is the customer's | Nothing on it names ReachKit. Each page says once that it was written with AI from the business's facts. |
| Search engines are told | Every publish, update and removal is announced, with no step for the customer. Each page's state on Google is read weekly, daily until indexed. |
| Hosted reads are counts | By page and day: fetches by AI apps and search engines, visits by where people came from, clicks to the business. No cookie, script, identity or address, and never our own looks. |

## §8 Mail

**User gets** Only the mails below, each saying why it arrived and how to stop it, where it can be stopped. Three switches in Settings, and one opt-out for an address. No newsletter.

| name | rule |
|---|---|
| To a visitor | The free page, a question we need answered for it, or why there is none. Then at most three notes in a week, one a week after while the page has news, one for a checkout not finished, and the launch's two deadline mails. The opt-out, or buying, stops them all but the page. |
| To sign in | The sign-in link; the payment received; a second payment or one on a closed account; the sign-in address changed. |
| In setup | Three reminders while nothing is live; the DNS record, to whoever they name; the first check finished; the website connected. |
| With no website | The link back to their start; you already have an account; who should own the name; a detail the registry refused; the name is yours; confirm your email, on days 3, 8 and 12; the name is offline; we could not buy it; confirm a year's payment; the next year costs over €40; the homepage is ready, needs something, still waits, or is live. |
| About pages | A page is ready; the first page is live; the Monday mail. Each has its switch. An address that stopped working has none. |
| On leaving | Cancelled; access ended; pages go offline in 7 days; one win-back after 30 days, which the opt-out stops; running again; account closed. |
| To the owner | The digest and what cannot wait for it (§6). |
| Unwritten keys send nothing | A mail with a missing sentence or link is not sent. Every mail is from `hello@reachkit.app`. |
| Sent, or stores why | A mail that fails keeps its reason and is tried for 3 days, then the owner is told. Nothing goes twice. A list of who is due that cannot be read is a failure, never "nobody". |
| An opt-out stops marketing only | It stops a visitor's notes and the win-back in one click, and a spam complaint counts as one. Sign-in, billing, account and page mails still arrive, with every switch off too. |
| The Monday mail | Once a measured week: last week's pages and visits, Overview's four tiles, this week's pages with *Stop This Page* and *Edit*. It names what needs the customer, each changed fact with its *Stop This Change*, and why a week is empty. |

## §9 Technical issues

**User gets** Faults in plain words, with a count, a severity and who fixes each, on the report, the dashboard and in the mail. Checked again every Monday.

| name | rule |
|---|---|
| The checks | Titles and descriptions missing or repeated, pages kept off Google, no sitemap, slow pages, dead internal links, not usable on a phone, no structured data, answer readers blocked, a main site that does not link its blog. A page meant to be left out is not counted. |
| Answer readers and training crawlers are two lists | Only a blocked answer reader is a fault. A blocked training crawler is not. Pages we host allow both. |
| Severity and who does it | Critical (site-wide, or a quarter of the pages), Worth fixing or Nothing to fix. Each is the customer's ten-minute fix, which we give them, or ours. |
| A check that could not run | It says so in one line, never "no issues found". |
| Delivery is re-attempted for seven days | A page that could not be delivered is tried daily for 7 days, then the customer is told. |

## §11 Not in the MVP

- **Not built.** Perplexity; a connection to the customer's own CMS; several sites, seats or workflows; engine settings; a WCAG certification; Stripe Tax; a second score; images in articles; A/B pages; backlinks and outreach; report removal by sign-in; UI or mail written by a model.
- **Hosted pages are the one destination.** Articles go live on the customer's subdomain or, with no website, on the bare name beside their homepage. Titles and descriptions on their own site are theirs to fix.
- **No restricted data, rank or embeddings.** No Ahrefs, Semrush or other reseller-restricted data; no "AI rank position" or sentiment.
- **After launch.** How complete a Business Profile is, and Merchant Center; countries and languages beyond §6; compliance and legal work, which is no review, step or gate until the owner brings it back.
