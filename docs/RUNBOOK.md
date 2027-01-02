# Runbook — operating ReachKit alone

Only what the code cannot show: vendor dashboard settings, where each secret lives, the box's tools
and how to put them back, and the deploy, rollback and restore commands. How work flows is
`docs/PROCESS.md`. What the product does is `docs/SPEC.md`. Nothing here is read by the running app.

---

## 1. Landing a change

A change reaches `main` through the four gates (`typecheck · lint · unit`, `audit`, `schema · RLS`, `no overflow · axe`) and GitHub
auto-merge (`docs/PROCESS.md` rule 4). The gates run on GitHub Actions, not the box (rule 6, Where checks run); `heavy.sh` and
the local suites below are its exception path only (CI down, or a failure only CI shows). This page starts after the merge.

**The box's own checks.** `scripts/hygiene.mjs` is part of `audit`. The nightly drift-audit run, and
`rk-hygiene.timer` at 05:30 UTC, open one `[hygiene]` issue when it is red and comment while it stays
red. The timer runs `/root/ops/reachkit/bin/hygiene.sh`, which runs that script with `--box`; its log
is `/root/ops/reachkit/log/hygiene.log`. `rk-guard` (`/root/ops/reachkit/bin/resource-guard.sh`)
reports low memory, swap, load, leaked processes and heavy work in the main checkout. `node
scripts/box.mjs` (`npm run box`) reports worktrees and leftovers by hand.

**Deploys.** `rk-deployer` (`/root/ops/reachkit/bin/deployer.sh`) takes main's head to production
once per UTC day when `main` moved since the last production deploy, never starting 07:30–08:30 UTC. A commit whose build
ends without a Ready twice, by the deployer or by hand (`state/deploy-prod.tries.<sha>`), is held until `main` moves, and the
owner's digest has one line for it (`{"kind":"build_failed","sha":"<sha>"}` on the box's trigger, §4). Both scripts refuse, naming the file, while the commits since production add a migration that `state/migrations-applied.txt` does not list as `<file> applied`, written there when it is applied (§9), or `<file> later`. There is no standing dev build and no dev check in front of production (owner 2026-11-25).
Once production is Ready it `PUT`s `https://reachkit.app/api/jobs` to sync Inngest and runs `scripts/smoke.sh --free` against production (`state/prod-check.last`).
`redeploy.sh` syncs the same way. A red check files or comments on one
`[deploy] production check red` issue. `docs/ops/deployer.sh` and
`docs/ops/redeploy.sh` are exact copies of the box's scripts, as are `weekly.sh`, `health-watch.sh` and `vercel-budget-next.mjs` beside them; the box runs them from `/root/ops/reachkit/bin/`. To
recreate one, copy it there with mode 755; a change to one on the box is committed here in the same step.
`bash docs/ops/deployer-dry.sh docs/ops/deployer.sh` and `bash docs/ops/redeploy-dry.sh docs/ops/redeploy.sh` run their dry cases.

| Command | Does |
|---|---|
| `bash /root/ops/reachkit/bin/redeploy.sh --reason "<why>"` | deploys main's head to production by hand, after a reviewed merge; a night's merges go in one deploy. Refuses (exit 3) while `state/deploy-prod.inflight` is under 30 min old, (exit 5) 07:30–08:30 UTC, and (exit 6) for a commit built twice without a Ready; `--urgent` overrides the two-build refusal, never the hour. The Vercel budget never holds a deploy |

Every production deploy is one line in `/root/ops/reachkit/state/prod-redeploy.log`: UTC time,
target, SHA, deployment id, trigger and reason. `state/deploy-prod.sha` is the last Ready production
SHA. `/api/jobs` is served by production, so a job change takes effect only once production is
deployed. Vercel's own status on a commit is not a check: Git deployments are off (`vercel.json`
`git.deploymentEnabled: false`).

### Rolling back a deploy: we do not

**Roll forward only** (§9 *Backups and restore*, `docs/PROCESS.md` rule 4). A bad production build is fixed by a revert commit on `main`,
deployed like any other change. A stored report lifts forward only (`src/lib/scan/report.ts`), so an
older build put back on `reachkit.app` fails on every report a newer build wrote.

No script on the box takes a SHA, a ref or a deployment id, so none can put an older build on
production. Vercel can (the dashboard's promote control, `vercel rollback`, `vercel promote`), and
that door stays shut by decision, not by a guard. A build that fails is never aliased, so a failed
deploy is not a rollback.

**When production is broken:** `KILL_SWITCH` (§5) first if it is spending or writing wrongly, then a
revert on `main`, then a deploy. Reverting code does not revert what a build already stored; that is
§9.

### Where CI runs

The repository is public (owner, 2026-10-22), so every job runs on GitHub-hosted `ubuntu-latest`.
The box runners are deregistered from the repository, and no variable chooses a runner. A pull
request from a fork waits for approval, and the default token is read-only. `Nightly`
(`.github/workflows/layout-nightly.yml`) runs every job on `main` at 02:41 UTC and opens or comments
on one `[nightly] full run on main is red` issue.

Two required checks each gather parts that run side by side: `typecheck · lint · unit` (`static`,
`unit n/m`) and `no overflow · axe` (`sweep n/m`, `sweep rest`). A red one is explained in the log of
its part. To add a part, extend that job's `matrix.part` in `ci.yml`; the cases are dealt out by it.

Never register a self-hosted runner on this repository while it is public.
`gh api repos/tim-clifford6991/reachkit/actions/runners` must read `total_count: 0`.

---

## 2. Environments

| | |
|---|---|
| Rule | one Vercel project, one Supabase project, one set of bindings (owner, 2026-09-08) — no duplicate projects, environments or databases |
| Vercel | team `timclifford` (`team_lFEcKlyuKD5risdEnak7iRIm`), **Pro plan** since 2026-11-07 (#2477); project **`reachkit`** (`prj_QJUivDYYshplvV0enuc2oZNIjcnd`), production branch `main`, Node 24, Next.js preset, no root directory. Spend Management (team, Settings, Billing) is the owner's: an $80 on-demand budget with the pause off (owner, 2027-01-02), so spend goes on past it and every website stays up. Never turn the pause on: all customers' websites are in this one project, and each would answer 503 [`DEPLOYMENT_PAUSED`](https://vercel.com/docs/errors/DEPLOYMENT_PAUSED). Vercel mails at 50, 75 and 100%, and the hourly `rk-vercel-budget` (`/root/ops/reachkit/bin/vercel-budget-next.mjs`) opens one `[ops] Vercel on-demand budget at N%` issue at each, once a billing cycle; it changes no Vercel setting. Hobby's soft-block of 2026-11-07 answered 402 |
| Production | `reachkit.app` (and `www.`); `dev.reachkit.app` is retired and redirects here |
| Demo host | `demo.` before the app host: `demo.reachkit.app`, `demo.localhost` locally. Every `/app` address there is the live demo from the CDN, a copy rendered once a day, by each production deploy and after one of our own pages goes live, framed only by the app host; `scripts/warm-demo.sh` renders the addresses one after another, from the deploy's `scripts/smoke.sh --free` and from `rk-demo-warm.timer` every 15 minutes, which reads the copy and renders only what has expired; every other path 308s to the app host |
| Preview | none; Git deployments are off |
| Database | one Supabase project, `reachkit` (`kleepxxddbcnfsfwudoe`), Postgres 17, us-east-1, **Pro plan** since 2026-11-29 (ruling 108, #2722): 8 GB disk included, 250 GB uncached egress a month, 7 daily backups. The Spend Cap is on by default; whether it stays on is the owner's open choice. The org is Vercel-Marketplace-managed: uninstalling that integration would delete the org and the database; the exit path is a transfer to a Supabase-managed org |
| Jobs | Inngest app `reachkit`, registered at `https://reachkit.app/api/jobs` |
| Mail | Resend, sending domain `reachkit.app`; `MAIL_FROM` is `hello@reachkit.app` (§6) |
| Payments | Stripe: one product `ReachKit`, two monthly tax-inclusive prices, the €79 list price bound as `STRIPE_LIST_PRICE_ID`, which every checkout sells, and the €49 launch price bound as `STRIPE_PRICE_ID`, kept only for its existing subscribers; before `FOUNDING_ENDS_AT` checkout adds the coupon `launch-offer` (€30 off, forever), which must exist in live and test mode, and accepts no promotion code; Stripe Tax off; webhook `/api/stripe/webhook`; customer portal on. Production's four Stripe bindings are live-mode values; the preview target carries the test-mode four |
| Hosted CMS | customers point `content.{their-domain}` at `HOSTED_EDGE_CNAME_TARGET` (`edge.reachkit.app`); per-customer domains are added through the Vercel Domains API. The dogfood's hosted host is `content.reachkit.app` (owner, #1045), attached only through the product's own Check, never by hand |
| Local | `npm run dev` on `http://localhost:3000`, bindings from `.env.local` (names in `.env.example`) |

### Stripe dashboard

Each setting is the owner's, in live and in test mode separately unless it says otherwise.

- **Developers → Webhooks:** the endpoint `{app origin}/api/stripe/webhook` subscribes to exactly the
  events in `src/lib/account/provisioning/events.ts` (any other answers `400`); its signing secret is
  `STRIPE_WEBHOOK_SECRET`.
- **API version `2026-05-27.dahlia`**, the live endpoint's (read 2026-10-02); `src/lib/account/stripe/client.ts`
  pins the same, so reads and events share one shape. To change it: create a new endpoint on the new
  version, move `STRIPE_WEBHOOK_SECRET` to it and the pin in one deploy, then delete the old endpoint.
- **The prices:** `unit_amount` 4900 for `STRIPE_PRICE_ID` and 7900 for `STRIPE_LIST_PRICE_ID` · `eur` · `month` · `tax_behavior inclusive`, the four fields
  `scripts/check-price.mjs` compares on every build. They are immutable on a Stripe price: a wrong
  one is fixed with a new price, never an edit.
- **A business with no website.** It starts at `/website-setup/start`, which nothing links to yet and which answers only while its switch is on (§4), or with one box trigger call (§4),
  `{"kind":"checkout","email":"<theirs>","business":"<name>","country":"DE","language":"de","place":"<town>"}` (`place` may be left out), which
  mails nothing and answers the link of their name screen, good for 30 days. There they choose the name and go on to Stripe, whose page closes after
  an hour. It sells the plan at the day's price, €29 a month for the site, and the name's first year once; neither needs a Price in Stripe. `already_paying` means that address has a running plan, `deleted` a deleted account, `has_website` an ended one that has its own, `has_name` an ended one that holds a name. A name with a row in `name_orders` is bought by the app (§4). Only one agreed outside this checkout is charged by hand: the saved
  card twice the registry's yearly price, rounded up to a whole euro, as a **payment** on that customer, never an invoice: our webhook
  reads every invoice as the subscription's, save the yearly ones `name-years` makes for a renewal. A name charged by hand has no row, so buy it in Vercel as §4 says for a stuck one, only once the charge has succeeded.
- **The four Stripe bindings move together.** `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID`,
  `STRIPE_LIST_PRICE_ID` and `STRIPE_WEBHOOK_SECRET` are replaced as one, on both targets, then redeployed. A live key with a
  test price fails the build; a crossed webhook secret is silent until a payment's webhook answers
  `400` with `{"event":"stripe_webhook","outcome":"signature"}`, and the provisioning backstop
  opens the account within the hour and mails the owner only if the buyer's return did not open it.
- **Settings → Business → Branding:** icon `public/brand/mark-512.png`, logo
  `public/brand/logo@2x.png`, brand and accent colour `#5b4be0`. **Public details:** business name
  `ReachKit`, and Terms of service `https://reachkit.app/terms`. Checkout sends no terms tick
  (`consent_collection`), by owner ruling 2026-11-06/2026-11-07.
- **Settings → Customer emails:** whether Stripe mails the paying customer an invoice and receipt.
  Stripe sends none in test mode, and ReachKit sends no receipt of its own. The API cannot read it.
- **The customer portal** configures itself from `PORTAL_FEATURES` on first use and reuses the one
  active configuration whose `metadata.reachkit` matches; do not edit it in the dashboard. The
  untagged ones are left over and can be deactivated.
- **The test customer’s card.** Beside the live four, production may hold three values from Stripe's test mode, which only
  the test customer uses: `STRIPE_TEST_SECRET_KEY`, `STRIPE_TEST_LIST_PRICE_ID` (€79, the fields above) and
  `STRIPE_TEST_WEBHOOK_SECRET`, from a test-mode endpoint at `{app origin}/api/stripe/test-webhook` on the same API version with
  the events of `src/lib/account/provisioning/events.ts`. The coupon `launch-offer` must exist there too: €30 off, `eur`, forever.
  The page names whatever is missing or wrong and opens no checkout until it is right. Delete the test customer before removing
  the values: deleting ends its test subscription with them.
- Two v2 prices are still `active` on archived products ("Solo Monthly €59", "Growth Monthly €129").
  Nothing binds them; deactivating them is a dashboard act.

### The first live payment

One payment on a real card, watching the production runtime log, in order:

1. `{"event":"stripe_webhook","outcome":"provision","type":"checkout.session.completed"}`.
   `"outcome":"signature"` instead means the webhook secret is crossed.
2. `{"event":"provision","outcome":"created"}`.
3. The `users` row: the paying address, `stripe_customer_id`, `checkout_session_id`, and a
   `paid_through` about a month out. One still on the column's default means the subscription could
   not be read: look for `{"event":"billing_open_subscription","outcome":"vendor"}`.
4. The sign-in mail, in a real inbox.
5. No `payment-unprovisioned` owner mail: it means the webhook did not open the account and the backstop
   had to. No mail does not prove the webhook works, since the buyer's return opens the account too; step 1's
   log line does.

ReachKit refunds nothing by itself but a name it could not buy or renew (SPEC §3). A refund made by hand is three
dashboard acts, in `docs/walk/refund.md`.

A refund of the last paid month, in full or all but the name's price, or an opened dispute on any month, ends access at once (SPEC §3): the
webhook cancels the subscription, then sets `paid_through` to now. The endpoint must subscribe to `charge.refunded`
and `charge.dispute.created`. Any other partial refund changes nothing, nor does one of a month before the last paid one: for
the 30-day money back with a second month already paid, refund both. A dispute won later restores nothing by itself.
To restore access by hand: in Stripe, open the customer and create a subscription on the Price the customer was on.
Its `invoice.paid` finds the account by customer id and sets the plan to active. Then clear the
hosted-retention clock so the pages stay up:
`update sites set hosted_serving_ends_at = null, hosting_end_notice_at = null, hosting_end_reminder_at = null where user_id = '<id>';`

---

## 3. The bindings

`src/lib/config/env.ts` is the schema: a missing or malformed binding is a boot failure, and
`.env.example` lists every name with a blank value. The owner pastes every value in the Vercel
dashboard, on **both** the production and the preview target; a target missing one cannot build.
Sensitive rows are write-only. Agents never see a value.

| Where it lives | Names |
|---|---|
| Vercel, both targets | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID`, `STRIPE_LIST_PRICE_ID`, `STRIPE_TEST_SECRET_KEY`, `STRIPE_TEST_LIST_PRICE_ID` and `STRIPE_TEST_WEBHOOK_SECRET` (optional; production only; §2 *The test customer’s card*), `RESEND_API_KEY`, `MAIL_FROM`, `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD`, `ANTHROPIC_API_KEY`, `INNGEST_SIGNING_KEY`, `INNGEST_EVENT_KEY`, `IP_HASH_SALT`, `KILL_SWITCH`, `OWNER_EMAILS`, `NEXT_PUBLIC_APP_URL`, `HOSTED_EDGE_CNAME_TARGET`, `VERCEL_API_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID`, `POSTHOG_API_KEY`, `POSTHOG_HOST`, `ANTHROPIC_ADMIN_KEY` (optional), `RESEND_WEBHOOK_SECRET` (optional; unset refuses every mail webhook), `GOOGLE_SEARCH_CONSOLE_KEYS` (optional; unset reads no engine), `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` (optional; the sign-in a founder connects their own Google account with, callback `/api/google/callback`; without both nothing is drawn or read), `GOOGLE_SEARCH_CONSOLE_OPEN` (optional; `true` only once Google has verified the sign-in), `GOOGLE_BUSINESS_PROFILE_OPEN` (optional; `true` only once Google has also granted the project Business Profile API access), `GOOGLE_REVIEW_ACCOUNT` (optional; the one account of ours that may connect while either is closed), none of these five ever blank, `RESEARCH_AGAIN_SITES` (optional; the domains, comma-separated, whose articles on old research are researched again, a paid step: a live one a day, and one waiting to go live before its publish time; absent is closed; anything but domains, blank included, fails at boot), `IP_HASH_SALT_PREVIOUS` (only while the salt is rotated, below), `BOX_TRIGGER_SECRET` (optional; unset refuses every `/api/ops/trigger` call; set it or leave it absent, never blank, which fails the boot) |
| Vercel, preview only | `HOSTED_TEST_HOST` (ignored on production) |
| Vercel, both targets | `DEMO_DOMAIN` (ReachKit's own domain, the site the live demo draws; unset or naming no site, every demo address answers an error page; never blank, which fails the boot) |
| The owner's shell only, never Vercel | `DATABASE_URL` (Supabase → Project Settings → Database) |
| Nowhere | `RK_FIXED_NOW`, a test fixture; a real deployment refuses to boot with it |
| The box, `/root/projects/reachkit/.env.local` | the keys box scripts read (`scripts/vendor-snapshot.mjs`, `npm run costs`); its `SUPABASE_*` are placeholders |
| The box, `/root/ops/reachkit/secrets/box-trigger.secret` (mode 600) | `BOX_TRIGGER_SECRET`'s value, the box's only token for the trigger; never `INNGEST_EVENT_KEY` |

`VERCEL_API_TOKEN` must be scoped to the team `timclifford`; a token of another scope is answered 403
even with `VERCEL_TEAM_ID` set. Renewing a customer's name spends on the team's card, so the token's owner must be allowed to buy domains. `IP_HASH_SALT` is a fresh random value per environment, at least 32 characters, or the app does not start.

### Rotating a secret

1. **Mint the new value at the vendor** (Stripe → API keys, Supabase → project API keys, Resend →
   API keys, DataForSEO → API access, Anthropic → API keys, Inngest → the app's keys). Where the
   vendor allows two live keys, create the new one before revoking the old.
2. **Paste it into Vercel** on **both** targets.
3. **Redeploy.** A binding is read once, at module load.
4. **Watch the boot:** one `{"event":"boot_invariants","check":"…","outcome":"checked"}` line per
   check; a failure names the binding (§7).
5. **Exercise the vendor once.** Stripe: open the customer portal from `/app/settings`. Resend: the
   vendor's dashboard shows the send. Supabase: any signed-in page. DataForSEO and Anthropic: one
   free scan.
6. **Revoke the old value at the vendor**, and only then. A wrong `SUPABASE_SERVICE_ROLE_KEY` takes
   the whole product down. `IP_HASH_SALT` has its own steps, below.

### Rotating the root secret

`IP_HASH_SALT` is the root every server key is derived from (`src/lib/crypto/keys.ts`). It seals a
stored sign-in link and a customer's Google access, and signs every mailed link. `IP_HASH_SALT_PREVIOUS`
only opens and verifies; nothing new is sealed or signed under it. The owner does every step.
Production and preview each have their own root. Rotate **one target at a time**.

1. **On the target you rotate, set `IP_HASH_SALT_PREVIOUS` to that target's current root, and
   `IP_HASH_SALT` to a fresh random value for that target**, then redeploy that target. Links in mail
   already sent still work. Free-scan rate limits start fresh.
2. **Drop that target's `IP_HASH_SALT_PREVIOUS` after the longest link lifetime**, then redeploy that
   target. Sign-in links last hours and planned-page links end on their day, but unsubscribe and
   opt-out links never expire. The law gives an unsubscribe link 30 days after the mail was sent,
   so wait 30 days. Google access is sealed again under the new root by that night's `account/daily`.
   After a leak, drop it at once; links mailed earlier then answer "invalid", and Google access not yet sealed again reads *Access ended*.

---

## 4. The jobs

Nine, closed. The registry is `src/jobs/index.ts` and it is a frozen array — a definition that is
not in it is unreachable over HTTP. `src/jobs/client.ts` is the only file that names the platform.

| Job | Trigger | Does | In the kill switch |
|---|---|---|---|
| `draft/generate` | cron `3 * * * *` | next opportunity → pipeline → `in_review`, veto clock starts, daily mail. The tick is hourly; a site's page for a date is written in the hour whose start plus its veto window is at, or less than an hour before, that date's publish time in the site's zone (#1337). The tick sends each due site as `draft/generate/subject`, keyed `draft:{site}:{date}` (a day asked again while its research is queued adds `:pending:{hour}`), to its own run (`draft-generate-subject`): one per site, five at once, ten starts a minute; steps `notice`, `select`, `write`, `review`. A day owed with nothing recorded in `draft_days` is sent on the next tick while its window is open | ● |
| `publish/execute` | event `publish/execute` | state machine → destination | ● |
| `publish/retry` | cron `0 * * * *` | approves and sends the pages whose window has ended, a customer's first page at any hour (a site connected in the 07:30–08:30 UTC deploy pause too: the pause stops deploys, not this tick), then claims failed pages whose retry moment has come round, then runs the live check of every page published at least 24 hours ago with none recorded; under the switch a due check waits for the first tick after the release | ● |
| `weekly/refresh` | cron `41 * * * *` | weekly scan per active site, gated on that site's local Monday. The tick's step is `due`; each due site is sent as `weekly/refresh/subject`, keyed `weekly:{site}:{week}:{hour}` (the tick's UTC hour, so a released week is taken again on the next tick), to its own run; an hour with no site due enters no step, (`weekly-refresh-subject`, bounded as the draft one), whose steps include up to three `late-answers-…` (free reads of queued answers, #1160), `search-…` and, last, `mail-owed-…`. The same tick sends each measured week with no Monday mail as its own run, keyed `monday-mail:{scan}:{hour}`, step `tell-…`; its `monday_mail` row in `ops_events` says where it stands | (stopped inside the run, not by the runner) |
| `lead/nurture` | cron `26 * * * *` | retries the free first pages still owed, then advances sequences over `next_touch_at` | |
| `account/maintenance` | cron `*/15 * * * *` | what falls due at any minute: sign-in chase, payment with no account, hosting-end notice, purge, setup reminder, stuck weekly scan, cancellation mail, owed mails, destination health, and a cached report at its price boundary. Step `due` asks for all of them; each with something due then runs in its own step (`purge`, `owed-mails`, …), retried alone. One step of the job at a time, across ticks | |
| `account/daily` | cron `10 0 * * *` | what falls due once a day, each in its own step, retried alone: `vendor-days`, `hashes`, `google-access`, `job-days`, `page-html` (up to 96 batches, §8), `free-pages`, `site-starts` (websites started and never paid for, after 30 days), `name-years` (a customer's own name: auto-renew off, and the year charged, then renewed), `waiting-pages`, then from 07:10 UTC `win-back`, `name-owners`, `name-confirmations` (the registrar's mail to a bought name's owner, read until it is confirmed) and `owner-digest`. The run waits between the two groups, so its `job_runs` row is written after 07:10 | |
| `lead/first-page` | event `lead/first-page` | sent when a visitor asks for their free page: writes and mails that page in step `deliver`; `degraded` where nothing arrived yet, and the `lead/nurture` tick retries it. Five at once, ten starts a minute | ● |

Two ids are sendable events (`src/jobs/types.ts`, `JobEvent`):
`publish/execute`, `lead/first-page`. The other clock-triggered jobs have no event;
two of them send `…/subject` events to their own per-site runs, so ten functions are synced.
Every mail carries `Idempotency-Key: {kind}:{digest of the mail}:{UTC day}`, so a retried send,
or the same ops alert from a later tick that day, is one mail.

### Running one by hand

**Apart from the box's trigger below, there is no endpoint, script or npm task that triggers a job.** `/api/jobs` accepts
`GET`, `POST` and `PUT`, but a `POST` is signature-verified by the SDK against
`INNGEST_SIGNING_KEY`, so it cannot be called by hand. The product itself sends these
events: `weekly/refresh/subject` with `first: true` when a setup completes (`src/app/(account)/setup/_setup/store.ts`) and on each checked change (`src/lib/scan/deep/remeasure.ts`), or `read: true` on *Read My Site Again Now*,
and `lead/first-page` for each free page asked for (`src/app/(public)/first-page/actions.ts`).

#### The box's trigger: adding or forgetting a test site, its test write, clearing a report, and deleting one person's data

`POST /api/ops/trigger` (`src/lib/ops/trigger.ts`) sends the test write below, this only
for the one `sites` row whose domain is the body's `"domain"` and which is a test site or the owner's own (its account is an
`OWNER_EMAILS` address, as reachkit.app's is; `is_test` is false there), and builds the payload and key itself. A test site is a `sites` row with `is_test` true, set only by the
service role (never a customer). The body is `{"kind":"test","domain":"<domain>"}`, optionally with `"date":"YYYY-MM-DD"` (site-local today to
today+7; else the earliest open planned date from tomorrow, else tomorrow). Refusals, all at 0¢ and
before any claim: no or wrong secret 401 (unset secret: every call), any other body 400,
`KILL_SWITCH` 423, 07:30–08:30 UTC (`BOX_TRIGGER_QUIET`) 409 `quiet_window`, no test site or owner's site with that domain 409 `not_a_test_site`, over the
day's cap 429 `{kind, count, cap}`. The caps a UTC day per site are `BOX_TRIGGER_CAP` (`src/lib/config/constants/costs.ts`), counted only from
its `box_trigger` rows in `ops_events`, each claimed before its send through `box_trigger_claim`, which counts the day's claims and inserts under one lock; `<n>` is one more than any
key already stored for that date. A conflicting claim answers 409 `retry`, a claim that
cannot be written 503 (so the route refuses every call where that function is missing), and a send that throws 502 (the claim still counts). Accepted is 202 with the key. Every
authenticated call adds one owner-digest line `box-trigger`; unauthenticated calls add at most one a
day.

```bash
curl -sS -X POST https://reachkit.app/api/ops/trigger \
  -H "Authorization: Bearer $(cat /root/ops/reachkit/secrets/box-trigger.secret)" \
  -H 'content-type: application/json' -d '{"kind":"test","domain":"reachkit.app"}'
```

**Clearing a report after a hand edit.** `/scan/{domain}` and `/scans` are cached under the tags `report:<domain>` and
`gallery` (`src/lib/scan/report-cache.ts`), and every writer in the app clears them. An edit made outside the app (a
takedown row in `domain_blocks`, the undo below, or a data migration or backfill that rewrites `report`) is cleared with
`{"kind":"revalidate","domains":["<domain>", …]}` (1 to 50 domains). It is authenticated like the others and answered
before the switch and the window, has no cap, sends nothing and spends nothing: one `box_trigger` row
in `ops_events` with no site, then 200 `{kind, code, domains}`. A domain that does not parse, or 51,
answers 400.

```bash
curl -sS -X POST https://reachkit.app/api/ops/trigger \
  -H "Authorization: Bearer $(cat /root/ops/reachkit/secrets/box-trigger.secret)" \
  -H 'content-type: application/json' -d '{"kind":"revalidate","domains":["<domain>"]}'
```

**Removing a report**: insert the `domain_blocks` row, then send `revalidate` for that domain to
`https://reachkit.app`. The tag clear reaches every deployment of the environment, older ones included. Backup, all environments at once: `vercel cache
dangerously-delete --tag report:<domain> --yes`. Never `vercel cache invalidate`: it serves the removed copy once more. The
page then shows the removal line; the address answers 410 from the next production deploy, which reads the list at build
(hand-deploy if the requester is waiting). Putting a report back is the same in reverse: delete the row, clear, deploy.

**Opening and closing Website Setup.** `{"kind":"website_setup","open":true}` lets visitors start a website alone; `false` stops it.
It answers 200 before the switch and the window, costs 0¢ and needs no deploy: one `website_setup` row in `ops_events`, whose newest `code` is the
answer (none is closed). Closed, `/website-setup/start` leads to `/website-setup`, and only a start that `checkout` opened goes on to payment;
a checkout already open at Stripe can still be paid until its hour ends. A 5xx: send it again.

```bash
curl -sS -X POST https://reachkit.app/api/ops/trigger \
  -H "Authorization: Bearer $(cat /root/ops/reachkit/secrets/box-trigger.secret)" \
  -H 'content-type: application/json' -d '{"kind":"website_setup","open":true}'
```

**Adding a test site.** `{"kind":"site","domain":"<domain>","country":"<GB|IE|US|AU|CA|DE|AT|CH>","zone":"<IANA zone>","place":"<city>"}`
(`src/lib/ops/test-site.ts`; `place` only where the business serves a city or town) adds a real business's public site as an
unpaid test site and sends its first pass once. The account is the first `OWNER_EMAILS` address with `+test-<first 8 hex of
sha256(domain)>` on its local part, `plan_status` `canceled` and no access; every mail goes there, never to the business.
The site has `is_test`, the zone, setup done and no destination, so nothing is published, pinged or mailed to the business.
After the shared refusals, all at 0¢ and before any write: any non-test site with that domain 409 `not_a_test_site`, four
test sites already 409 `test_sites_full`, the test sites' shared day full 429 `spend_ceiling`.
Accepted is 202 `{siteId, key}` (claim `site:<UTC date>:1`, cap `BOX_TRIGGER_CAP.site`); a domain already a test site creates and sends nothing,
200 `{siteId, created: false}`, or 429 while today's claim is held. Cost: the first pass at most 150¢ (300¢ if it measures
again), then 20–45¢ a test page. **No real business's domain goes in the repository, its tests,
this page or an issue**; the coordinator names them to the owner outside it, and nobody opens `/scan/{domain}` for a test site.

```bash
curl -sS -X POST https://reachkit.app/api/ops/trigger \
  -H "Authorization: Bearer $(cat /root/ops/reachkit/secrets/box-trigger.secret)" \
  -H 'content-type: application/json' -d '{"kind":"site","domain":"example.com","country":"GB","zone":"Europe/London","place":"Leeds"}'
```

**The test customer** is another thing: one pretend customer, not a business, for walking the whole app at 0¢. Signed in at one of
`OWNER_EMAILS`, open `/app/test-customer` and press Start. Follow the first address it shows in a private window, and give the mail
address it shows wherever one is asked for: it walks the free first page as any visitor will. Next runs the next timed step by moving the test customer's own dates. Delete purges it, once no page or scan is being made.
Its scans, topics and pages are copied when needed from reachkit.app's two newest finished weekly scans and its published pages, so
it needs both to exist. A step with no stored result is named on the page and buys nothing. With Stripe's test values set (§2), its
account is paid for with a test card from the free page; without them it opens as if paid. It proves neither a live payment nor how well
a new page is written.

**Forgetting a test site.** `{"kind":"forget","domain":"<domain>"}` marks the test site's account due for purge now and
runs the account purge (`purgeAccount`, the one deleter) at once: its `users` and `auth.users` rows, its site and every row the purge names,
with no mail to anyone and 0¢. After the shared refusals, before any write: no test site with that domain 409
`not_a_test_site`, the owner's own site (its account is an `OWNER_EMAILS` address) 409 `owner_site`. Done is 200
`{kind, domain}`, and the site no longer counts against the four test sites. A purge that stops part way answers 503, and the
account-maintenance tick finishes it.

**Deleting one person's data on request.** `{"kind":"forget_person","email":"<address>"}` counts what the person gave the free
page (`src/lib/free-page/forget.ts`) and deletes nothing: 200 `{leads, visits, starts, held, checkoutUntil, deleted: false}`. The same call
with `"confirm":true` deletes it for good: their requests, the websites and words entered, the websites they started and never paid for (`starts`), the pages nobody else's request reads, and
the address kept from a deleted account. `held` requests belong to an account and go when it is deleted. While a checkout of theirs
is open, or was paid in the last day, `checkoutUntil` says when it is over, and a confirmed call deletes nothing: 409 `checkout_open`;
repeat it after that time. `deleted` is true only where something was found and is gone. 503 is a run that broke off, or Stripe
unread: repeat it. If it then finds nothing, what was left is a website with no address or words, which the night deletes. It answers
before the switch and the window and costs 0¢; the digest line carries no address. First check that the request came from that
address, then count, then confirm. A public free report stays (see "Removing a report"), and so does an opt-out in
`email_suppressions`. Every night `account/daily` deletes the same for what is past its time (`FREE_PAGE.leadMonths`, `visitDays`),
logged as counts under `free_page_expired`. Type the address at the prompt, so it stays out of the shell's history; add
`"confirm": True` after `"email"` to delete.

```bash
python3 -c 'import json; print(json.dumps({"kind": "forget_person", "email": input()}))' | curl -sS -X POST https://reachkit.app/api/ops/trigger \
  -H "Authorization: Bearer $(cat /root/ops/reachkit/secrets/box-trigger.secret)" \
  -H 'content-type: application/json' -d @-
```

What the vendors keep is not reached by this. Resend deletes a sent mail and its log 30 days after sending; sooner only for a
legal erasure request to its support, with the mail's id (https://resend.com/security/gdpr). Stripe keeps the address on a
Checkout that was opened, paid or not, until a redaction job removes it: a public preview to ask Stripe for, most payments only after
90 days, and Stripe may keep what the law requires (https://docs.stripe.com/privacy/redaction).

Never `-v`, never `echo` the secret, never put it in a command logged to an issue. To rotate it, write a
new value to the box file (`umask 077; openssl rand -hex 32 > …`), then follow "Rotating a secret"
steps 2–3.

Otherwise the way to run one by hand is **the Inngest dashboard**, on the `reachkit` app:

- **A cron job** (`draft/generate`, `publish/retry`, `weekly/refresh`, `account/maintenance`, `account/daily`):
  find the function and use *Invoke*. A tick takes no data. Each of these is due-gated, so an
  out-of-hours invocation is expected to return `skipped` with reason `not-due` or `no-subject` —
  that is the job working, not failing.
- **An event job**: send the event with its payload, or *Replay* a past run. The payload keys are
  the job's `idempotencyKey` in `src/jobs/*.ts` — `publish/execute`
  takes `draftId` and `destinationId`. A delivery is deduplicated on those keys, so re-sending the same one is a no-op rather than a second run.
- **Next week's pass for one site, run now.** The owner sends `weekly/refresh/subject` from the
  Inngest dashboard with `{siteId, domain, zone, weekStart: <the site's next local Monday,
  YYYY-MM-DD>, at: <now, ISO>, early: true, key: "weekly:<siteId>:<weekStart>:early"}`. It is that
  Monday's pass, run now: it claims next week's row, commits the days from the site's first
  unwritten date, and its mail goes on that Monday. It costs that week's own budget, at most `WEEK_C`
  75¢, and that Monday then runs nothing for the site. Send it
  at the latest about an hour before the first date's draft tick. Any other `weekStart` is refused
  `not_next_week` before spend; a second send for the same week is `already_measured` at 0¢. Never
  send it without `early` and with `at` in the future: that claims next week and plans from that
  Monday, not from the first unwritten date.
- **A test site's page for a date, written now** (temporary). The owner sends `draft/generate/subject`
  with `{siteId, publishDate: <the site-local date, YYYY-MM-DD>, hour: <now, ISO>, test: true,
  key: "draft:<siteId>:<publishDate>:test:<n>"}`, a new `<n>` each time (the same key twice is one
  run). Only a test site (`sites.is_test`) or the owner's site may; any other is refused `not_a_test_site` at 0¢, and a
  day without room is refused `spend_ceiling` before spend. **All test sites share one day**: their spend summed, with the owner's
  site's own when it is the one run, is held to `CAPS.TEST_DAY_C` 1,000¢. A run starts only while its whole budget (`RUN_MAX_C`: 300¢ a
  first pass, 250¢ a test write) fits that day, and fits the product's ceiling with one `DRAFT_C` page to spare, so a scheduled
  morning page is still written; a day that cannot be read has no room.
  It runs the date's plan row, research, write and rules under a fresh `DRAFT_C` 250¢, and saves the
  page as a **test draft**: undated, `meta.test: true`, moving no topic, taken `in_review` (or
  `needs_attention` when the rules stop it) and then `skipped` by `draft/test`, so it never
  publishes, mails or starts a veto clock, and the date's 08:03 write still happens. Read it with
  `select title, body_md, meta, transitions from drafts where site_id = '<siteId>' and meta->>'test' = 'true' order by created_at desc`.
  Each run writes one `draft_test` row in `ops_events`.

#### A business with no website: its homepage

Each step is one box trigger call, `{"kind":"homepage","email":"<their sign-in address>","step":"<step>"}`, sent as above.
It answers 200, or a 4xx with a reason and changes nothing. After a 5xx, send the same call again.

1. The customer chooses a name and pays (*Stripe dashboard*, above), and setup asks what it offers and how to reach it, then who owns the name. One who paid on a public page, such as Pricing, needs `start` before they open setup, since only that checkout marks their site as having no website: an account with a website answers `has_website`.
2. The app buys the name: `account/maintenance` takes each `name_orders` row that is paid and has its owner's details and their OK to the registrar's terms, and runs `name` itself once it is registered.
   Saving the owner is what starts it. One still missing is asked for by mail after 2 days, and we are told after 7, to call. Where the registry refuses a detail, the customer is mailed and puts it right on the same screen.
   It buys at most 10 a UTC day and nothing while the kill switch is on. Where a mail says it got stuck, buy it by hand in Vercel with the customer as the registrant and auto-renew off:
   the next run finds it there. Where Vercel refused for a reason of ours, such as our card, the name waits and is tried every hour; `held_because` holds its code. Where a name could not be bought, the customer has 7 days to answer on Overview. For one who answers us instead, `another` with `"domain"` buys that name instead, at most as dear, and `refund` gives the whole first payment back and ends the plan,
   which the app does itself after the 7 days. Both answer `nothing_failed` where no name waits for an answer. A payment in Stripe's test mode buys nothing: its row ends `registered` with `order_id` `test`.
   Only to repair one, send `name` with `"domain"`, and optionally
   `"colour":"#rrggbb"` and `"logo"` (base64, at most 500 KB). It puts the name on the site, starts the first pass once, and serves nothing yet. Send it again to change the colour or the logo. A `taken` or mistyped name is put right the same way, with the right `"domain"` and the logo again,
   and the first pass then runs for that name. After `live` another name answers `already_named`.
3. The registrar mails the name's owner a link to confirm their address. Unconfirmed after 15 days, the name is switched off and the website with it. ReachKit reads it daily, mails them on days 3, 8 and 12, and tells us from day 12 on: call them.
   Vercel's interface can do neither of these, so they are done in its dashboard. To send that mail again: **Domains**, the name, **Resend** in the alert. To correct the address: the name's **Registrant** tab, the new address, **Save**; that mails the new address and starts 15 new days.
   Once the address is confirmed ReachKit no longer asks, so after changing a confirmed one empty `confirmed_at` in its `name_orders` row. A name still off after it was confirmed is for Vercel's support ([their steps](https://vercel.com/docs/domains/troubleshooting#pending-verification)).
4. The customer is mailed that their homepage is ready, reads it at `/setup/preview` and presses *Put It Live*. They are reminded once after 3 days, and we are told after 7, to call. On a call, and only on their word, `live` is the same step. Their name is served at once, or from the next hourly check while its records settle.
   One with nothing it offers, or no phone number or address, answers `needs_offers`, `needs_reach` or both, and is not put live: add it with them in Your Business first.

Release it to them on request, after a refund too (`docs/walk/refund.md`). Where, after `live`,
its name still does not open 24 hours after the first failed check, the owner gets one mail.

### Reading what a job did

Every invocation writes exactly one structured line to the deployment's runtime log, and never
more: `{"event":"job","jobId":…,"subjectId":…,"outcome":…,"durationMs":…}`, plus `step` on a
degraded outcome. No payload, no vendor response, no error text — the allow-list is
`src/jobs/observability.ts` and a fifth field fails a test.

`outcome` is one of:

| Value | Means |
|---|---|
| `ran` | it did its work |
| `skipped` | nothing to do — `reason` is `not-due` (a tick outside this subject's hour) or `no-subject` (the due-work query was empty) |
| `stopped` | the kill switch refused it before any spend and any write; `by: "kill-switch"` |
| `degraded` | it exceeded its own budget and stopped; `step` names which step |
| `failed` | the body threw. The line says so and says nothing about what was thrown |

Routes log the same way: `{"event":"request","routeId":…,"status":…,"durationMs":…}` and, where
one exists, `scanId` (`src/app/api/_log.ts`). `POST /api/scan` adds `outcome`. Vercel's runtime logs are the only place these go —
there is no log sink, no APM and no error tracker.

The weekly search step: `gsc_key_unreadable {entries, usable}` counts `GOOGLE_SEARCH_CONSOLE_KEYS` entries that are not a
service-account key whose `private_key` loads; none usable stores `bad_credentials` (`no_credentials` is the binding unset).
`search_engine_unread` and `search_engine_read` carry the last refused call's `step` (`token`, `verify`, `add`, `sitemap`,
`analytics`, `inspect`), `status` and `googleReason`: `SERVICE_DISABLED` the API is off in the key's Cloud project,
`PERMISSION_DENIED` the account does not own the property, `RESOURCE_EXHAUSTED` quota, `invalid_grant`/`invalid_client` a bad key.

**`ops_events`** keeps what the runtime log loses, and the once-only claims. Its kinds, and what `code` and `read` hold
for each, are listed once, in `OpsEvents` (`src/lib/ops/events.ts`), the only code that reads or writes the table; the
purge deletes a site's rows by `site_id`. Read one kind with
`select at, site_id, code, read from ops_events where kind = '<kind>' order by id desc limit 50`.

### Is it firing?

The heartbeat (#799) answers this without the Inngest dashboard or a Vercel log query. Every
invocation of every job — cron or event, whatever its outcome — upserts that job's one row in
`job_runs`: `last_run_at` and `last_outcome` (`ran`, `skipped`, `stopped`, `degraded`, `failed`).
Read it in the Supabase SQL editor on the target's project:

```sql
select job_id, last_run_at, last_outcome, stale_alerted_at, now() - last_run_at as quiet_for
from job_runs order by last_run_at;
```

| What you see | Means |
|---|---|
| every cron job within its interval (`account/maintenance` 15 min, `account/daily` 24 h, the others 60 min) | the crons fire; `skipped` is a tick with nothing due, not a fault |
| one job far behind the others | that function stopped — check it is synced on the `reachkit` app in Inngest |
| every row old, or the table empty | nothing is firing: the app is not synced, or `/api/jobs` is not answering |
| a job with no row at all | it has never run against this database — an event job nobody has sent yet, or a cron that never fired |

**The owner's operations mail.** `OWNER_EMAILS` gets one digest a day, sent by `account/daily`
at 07:10 UTC (`job_error_mails` key `owner-digest`/`daily`/day), also when nothing happened. It gives the UTC day
before beside the average of the seven days before it (`src/lib/mail/ops/day.ts`, stored rows only), then what needs the owner,
then each other occasion stored as an `ops_events` row of kind `owner-digest` since the last digest, in plain words
(`owner-digest-sent` holds the last row it listed; the short codes, such as a job's error class, stay in the rows), and the week's
section once that Monday has ended everywhere. A figure that cannot be read says so, and its cause is logged as
`owner_digest_unread`. Spend is the ledger's `cost_cents`, which the day's limit counts: the vendor's charge where it gave one, else
our estimate. `leads` keeps no creation time, so a report lead counts on the day of the first thing stored after it. Mails sent
counts only the kinds that store a send time. Only these come at once: a page that failed to
publish (`no-draft-at-publish`, `autopilot-stalled`, a `publish/*` job failing or stale, a stale
`account/*` job, whose mails would never go), a payment or
sign-in path that is down (`boot-refused`, a job whose claim found the database down, a sign-in link
not sent, once a day per cause, a payment with no account 30 minutes on, `payment-unprovisioned`, once per checkout), a customer's address whose record is right and whose secure
connection has not finished in 24 hours (`address-securing`, once per case, never for an owner's or test site), money that needs a person (`payment-dispute` with Stripe's deadline, once
per dispute; `refund-by-hand`, a second payment or a refund no subscription was found for, once per payment; `name-order`, a paid name that could not be bought or needs us (its row in `name_orders` says where it stands), once per name and day; `name-renewal`, a customer's name that was not renewed: its year is the Stripe invoice whose metadata holds `name_year`, the quote, and Vercel's `order`), `vendor-credit`, once per vendor, each once a UTC day at most, and a refused spend (`reached`, `site-reached`,
`kill-switch-engaged`, `ledger-unreadable`). A row that cannot be written is mailed at once instead.
`mail-unsent` names a mail that stopped: its tries are its `mail_try` rows in `ops_events`. Delete them to have it tried again; `mail_owed` holds a mail with no tick of its own, still waiting for this one.

**The stale-job alert.** After recording its own run, each invocation reads the other rows. A
scheduled job whose `last_run_at` is more than **twice its interval** ago is mailed at once when it
is `publish/*` or `account/*` (which sends the digest), else it is a `job-stale` digest line. `stale_alerted_at` records it; the job is not told again until it has run and
gone quiet again.

**The failing-job mail.** A job that throws on its first delivery is told to `OWNER_EMAILS` (at
once for `publish/*`, else in the digest) at most once per job, error class and Europe/Berlin day. The row in `job_error_mails` decides that, not
the mail vendor's key. A send that no owner address accepted deletes its row, so the next tick tries
again. A store that cannot answer still mails and logs
`{"event":"ops_incident_alert","outcome":"claim_unavailable"}`.

**The outside check.** The heartbeat cannot see *every* job stopping, so `GET /api/health`
reads the same rows on each request: `200 {"ok":true}` when every scheduled job with a row is within
twice its interval, `503` with `stale` (the job ids, mailed or not) or `reason` (`no-runs`,
`read-failed`, `daily-failed`) otherwise. `daily-failed` is `account/daily`'s last run ending
`failed`: it sends the digest, so no digest can report it. It clears when a later run ends otherwise. It needs no session, is never cached, and writes nothing. It judges the
crons in `src/jobs/schedule.ts`, which the job files run.

**The outage alarm.** UptimeRobot, run by the owner outside the box and outside Vercel, probes
`https://reachkit.app/api/health` and alerts the owner by email. Its HTTP monitor counts any
non-2xx or timeout as down, so the 402 of a Vercel soft-block (2026-11-07), the 503 `DEPLOYMENT_PAUSED`
of a Spend Management pause and the 503 of stale jobs (2026-11-09) or a failed `account/daily` all alert.

**The website alarm.** `rk-health-watch.timer` runs `/root/ops/reachkit/bin/health-watch.sh` on the box, which is outside
Vercel, every 5 minutes. It opens `reachkit.app`, `/api/health`, one customer's homepage, the newest article their sitemap names,
and a search of their article list (`?q=`), which is never cached and so fails when the database does.
After two failed rounds it tells the coordinator's session, and again every 6 hours; its log is
`/root/ops/reachkit/log/health-watch.log`. The website is the name in `state/health-watch.site`, or our own
`content.reachkit.app` while that file is missing. Write the first customer's name there once their homepage and an article
are live, and another when that customer leaves. All websites share one project and one database, so one
stands for all; a single customer's broken DNS is the hourly check's to find (§4).

Inside the product the alert is carried by the jobs themselves. One job stopping is caught by the
others (the 15-minute maintenance tick watches the hourly four, and they watch it). Every job
stopping is caught by the outage alarm: `/api/health` answers 503 with `reason` `no-runs` or the
stale ids, and UptimeRobot alerts on it. The heartbeat is installed only where `/api/jobs` mounts
the registry; a failed write logs `{"event":"job_heartbeat","outcome":"record-failed"}` and never
fails the job.

### Which job spent the CPU

Vercel reports Active CPU for `/api/jobs` as one figure, and every step is its own invocation of
that route. `job_days` splits it: one row per job, UTC day and site, with `invocations`, `cpu_ms`
and `wall_ms`, added by one atomic `job_days_add` per invocation. A per-site run counts under its
job with its `site_id`; a tick's own invocations have `site_id` null.

`cpu_ms` is the process's CPU over the invocation. Under Fluid compute, invocations that overlap on
one instance each see the others' CPU, so the figure is an upper bound; read it beside `wall_ms`.
A day with no row was not measured, which is not the same as 0. Rows older than 35 days are
deleted by `account/daily`. A failed write logs `{"event":"job_days","outcome":"record-failed"}`
and never changes the job's answer.

Per job and day, the costliest first:

```sql
select job_id, day, sum(invocations), sum(cpu_ms), sum(wall_ms)
from job_days group by 1, 2 order by 4 desc;
```

Per site, yesterday:

```sql
select site_id, job_id, invocations, cpu_ms, wall_ms
from job_days where day = current_date - 1 and site_id is not null order by cpu_ms desc;
```

### Why a site had no page on a date

`job_runs` keeps one row per job, so an hourly `skipped` overwrites the due hour that wrote nothing,
and Vercel Pro keeps one day of runtime logs. The draft tick also keeps one row per site and
date in `draft_days` (issue 1455): how that date's due hour ended (`drafted`, `no_page`, `failed`)
and why (`reason`, the engine's step such as `generate:no_opportunity`, or the error's class name):

```sql
select s.domain, d.publish_date, d.outcome, d.reason, d.decided_at, d.missing_alerted_at
from draft_days d join sites s on s.id = d.site_id
order by d.publish_date desc limit 30;
```

In the first due hour that starts at or after a paying, publishing site's publish time, a date with
neither a page delivered nor one the customer stopped is mailed to `OWNER_EMAILS` once, whether or
not a later page is going out (*"A site's publish time passed with no page for the day."*), with that
row's reason, or, where the page is written and waiting, with its title and the guard holding it, and `missing_alerted_at` records it. A row with only `missing_alerted_at` set is a date
whose due hour never ran for that site, for example a tick that did not fire or a site not selected
then. `no_page` with `generate:no_opportunity` and open, ready rows on file means the ranking left
nothing for the day: read `opportunities` for the site and SPEC §7's *Every day has a new page*. `;tried:` then lists each topic tried as `<topic>=<what ended it>`, and `generate:no_room` means the site's day or the product's was spent, or could not be read, so no other was tried; a page kept after others stopped is `drafted` with `next:tried:`. A reason ending `;ceiling:site` or `;ceiling:product` names the daily ceiling that refused the day's calls.

A paying customer with no page written two hours after setup is mailed to `OWNER_EMAILS` once, by the same tick, with the
step it stands at and its stored code (*"A paying customer finished setup more than two hours ago and has no first page."*).

The check after a tick (issue 1477) is each site's latest decided date, with how many open, ready
topics it held:

```sql
select distinct on (s.domain) s.domain, d.publish_date, d.outcome, d.reason,
  (select count(*) from opportunities o where o.site_id = s.id and o.status = 'open' and o.ready) as ready_open
from draft_days d join sites s on s.id = d.site_id
where d.outcome is not null
order by s.domain, d.publish_date desc;
```

A latest row that is not `drafted` while `ready_open` is above 0 means the run ended its day with a
topic still writable. Read the site's drafts for that date: each topic the run tried has a row with
its reason (`step_failed:pack:…` names what its pack lacked).

### The deep pass, for real

This is the one walk that runs a first pass on a real domain (`docs/SPEC.md` §6's supply, §7's calendar), and where to read each thing it did. It needs a paid account whose setup is
finished and the Inngest app registered (above).

**What starts it: saving setup's Site step (`completeSetup`, `submit.ts`).** `enqueueDeepPass` (`src/app/(account)/setup/_setup/store.ts`) sends `weekly/refresh/subject` with
`first: true`, keyed `first:{site}:{address}:{newest pass}`. Payment provisioning queues no pass.

**It runs once per site and address.** The key is the event's id, so any
second send for the same address, is deduplicated, and one after the window finds the pass ended; the pass adopts the site's onboarding row (`onboardingPassId`). A second pass
against a site that has had one is a changed market's check: the same event with `again: true`, keyed
`again:{site}:{scan}` on the row its request claimed, at most one change in `REMEASURE.changeDays` days. A pass for an address the
site has since left stops between steps. When the site's newest pass was for another address, the pass for the address now given
ends that pass's row if it is still claimed and starts a re-measure; when it was for this address, it starts nothing.

**What it may spend:** `CAPS.DEEP_C` = 150¢, re-checked between stages. The report ceiling does not
apply to this tier (`TIER_PARAMETERS.weekly.deadlineApplies` is `false`) and the founder is released
at `TIMING.deepReleaseMin` = 10 minutes whatever the pass is still doing. A cap degrades and never
throws (§8).

**The spend is ledgered per call, not per stage.** `fetches` has no stage column, so a stage's cost is read back through `fetches.source`:

| Stage | Buys | `fetches.source` |
|---|---|---|
| `reading_your_site` | the home and pricing documents | `egress.safeFetch` |
| `reading_access_rules` | nothing | — |
| `reading_your_market` | the profile, seed suggestions | `profile`, `dataforseo_labs/google/keyword_suggestions` |
| `checking_your_presence` | the customer at 300 rows, then each tracked rival at 100 | `dataforseo_labs/google/ranked_keywords` |
| `asking_the_twelve` | twelve queued SERPs and the paid battery | `serp/google/organic`, `serp/google/ai_mode`, `ai_optimization/chat_gpt/llm_scraper` |
| `scoring` | nothing | — |

Per-stage *timing* is `sites.setup_stage_times`, one instant per stage, written by
`src/lib/scan/weekly/first.ts`. One pass's own spend is
`select source, count(*), sum(cost_cents) from fetches where scan_id = …` (§8).

**What to read when it ends, in order.**

1. the job line — `{"event":"job","jobId":"weekly/refresh","outcome":…}`: `ran`, or `degraded` naming the
   step it stopped at;
2. the supply row — `select read from ops_events where kind = 'supply_pass' and code = '<scan id>'`:
   `{ tier, added, derived, sources, have, short, dry, unworded }`. `have` is the writable
   days out of `PLAN_DEPTH` (a week of seven and three spares); below it, the evidence and the
   stored questions ran out first, and `sources` says which ran dry. The week
   itself is committed at the end of that pass (`{"event":"week_planned",…}`) and, after that,
   every Monday;
3. `sites.setup_released_reason` — `completed`, `degraded`, `failed` or `deadline`;
4. `scans.stopped_reason` — `complete`, `time_ceiling`, `spend_ceiling`, `site_unreadable` or
   `failed`;
5. `/app/calendar` — the planned dates, at most one page each. Two pages on one date is a data
   defect and raises (`TwoPagesOnOneDateError`) rather than drawing both.

A pass that derived nothing still releases the founder and is not an error: zero proposals is legal
and never faked, and the calendar then states which kind of empty each date is.

### A pass's health

Every deep pass, weekly pass and re-measure ends by checking what it stored (SPEC §6, D58, #1287)
and keeps the answers on its own row, `scans.health`: `brand_volume`,
`market_terms`, `mention_rate` and `serp_timeouts` (D63, #1298: more than a fifth of the pass's
Google SERP reads met our own request bound), each with `pass`, a one-line `detail` and the
`items` that failed. The log line is `{"event":"pass_health"}` with the failing checks; `pass_health_failed`
means the checks could not be recorded, and the row then holds null, which nothing reads as
unhealthy. A pass with a failing check keeps its data and is left out of the rolling window the AI
mention rate is read from; the Monday owner digest lists it.

```sql
-- the passes a check failed on, newest first
select s.id, s.domain, s.tier, s.created_at, c->>'check' as failed, c->>'detail' as found
from scans s, jsonb_array_elements(s.health->'checks') c
where (c->>'pass')::boolean = false
order by s.created_at desc limit 20;
```

### An empty day, and which kind

One account per date, first match over `EMPTY_PRECEDENCE`
(`src/app/(account)/app/calendar/empty.ts`), total — so every empty date carries exactly one
written line and none is padded. What a real run can produce today is narrower than the union: the
calendar's own read supplies no instruction and no stopped day (`readCalendarFacts` leaves both
empty), so those two arms cannot fire from this screen.

| Cause | Fires when | Read it from |
|---|---|---|
| `instruction` | a Fix is dated to the day — not read yet | — |
| `reachkit_stopped` | ReachKit's own stopped-work record says so — not read yet | — |
| `page_cannot_go_live` | the date's draft is `skipped` or `unpublished` | the draft's state |
| `customer_change_holds_pages` | publishing is off, or the destination is disconnected | the site's publishing settings |
| `page_held` | a page was planned for the date and did not go out | the publishing machine's held days |
| `supply_unmeasured` | the scan derived no questions, or the site never held a topic | `scans.report`, `opportunities` |
| `supply_exhausted` | `supplyDepth().unused` was read **and** is zero | the `supply_pass` `ops_events` row, `{"event":"week_planned"}` |
| `unattributed` | nothing above is established, or the publishing facts were unreadable | the last arm, never a widened one |

`supply_exhausted` is proven only: a depth that could not be read is `null` and not zero, and the
date falls to `unattributed` rather than telling a customer their market is empty on a day the
database merely broke.

### Checking a stored pass again

`npm run pass -- --site <domain> --replay <scanId>` runs production's own step after a stored
weekly report again (`finishWeekly`, SPEC §6): the topics, the rivals' monthly re-check where it is
due, and the health checks. It costs 0¢ and reaches neither production nor a vendor. It prints each
of them with the ledger, and exits 0 when the acceptance list holds. No other pass is replayed.

The pass is read from `scripts/pass/snapshot/<first 8 of the scan id>.json`. To add one, run the
statement in `scripts/pass/export.sql` through the Supabase connector, read-only, in the checked
chunks `scripts/pass/assemble.mjs` describes. The file it writes holds the site's own rows, so it is
gitignored and never committed. A pass older
than 30 days can no longer be exported: its pages' html was pruned (§8).

| Flag | Does |
|---|---|
| `--live --env-file <path>` | Buys the calls the stored pass never made, and keeps them in `<first 8>.live.json` so the next replay is 0¢. |
| `--cap-cents <n>` | The live run's ceiling. Default 30. |
| `--keep` | Leaves the local database up afterwards. |

It rebuilds this worktree's local database (`scripts/db-substrate/`), so do not run it beside
`vitest --project db` or the layout sweep in the same worktree. `RK_PASS_VERBOSE=1` prints the
pass's own log lines.

### Testing one page

`npm run page -- --site <domain> --type <type> [--topic "<q>"]` writes one page through the
product's own stages (SPEC §7, D41, D43) and prints its path, each check's result and the cost.
`<type>` is one of `listicle`, `how_to`, `research`, `qa`, `insights`, `update`.

| Flag | Does |
|---|---|
| `--topic "<q>"` | the question the page is for; without it, the type's own default for the site's market, or the site's first live page for an update |
| `--fresh` | rebuilds the context pack; without it a rerun reuses the one cached under `.review/page/packs/` and spends nothing on research |
| `--out <dir>` | where the page (`<type>.md`), its pack (`<type>.pack.json`) and the run's record are written; `.review/page` by default |
| `--cap-cents <n>` | the run's ceiling: a call that could pass it is refused. 120 by default, what one page with its retry and fix can reserve; `CAPS.DRAFT_C` bounds the page too |
| `--env-file <path>` | the bindings; `.env.local` by default. A worktree has none: pass the main checkout's |

The box holds no database key, so the site's production rows are read from
`scripts/page/snapshot/<domain>.json`: the report, the profile, the pages the scan read, the
market, the knowledge base with the founder's answers, and the pages ReachKit has live.
`scripts/page/run.ts` names each member and gives the queries the export is taken with through the
Supabase connector. The research reads, the one search and the
model calls are live and count towards the test sites' 1,000¢ day (SPEC §0 *Test site*, `CAPS.TEST_DAY_C`). Nothing
is written to a database or published. A page the checks stop exits 2 and still writes its text, so
the failure can be read.

---

### Countries and languages (D66)

A site is measured in the country and language stored on it (`sites.country`, `sites.language`; SPEC §6, D66, #1311). To see or correct one site's:

```sql
select domain, country, language from sites where domain = 'example.de';
update sites set country = 'DE', language = 'de' where domain = 'example.de';  -- a pair from the list only
```

Both null means no pass has read the site yet; its next pass reads and stores the pair. A pair that is not on the list is read as none.

**To add a country** to a language that is already supported, add one row to `COUNTRIES` in `src/lib/locale/locales.ts`: the vendor's own name for it (DataForSEO `location_name`), its languages (its own first, which volumes are read in), its domain ending, dialling prefix, currency marks and names. Check first that the vendor serves that country in that language on every endpoint a pass uses: one live call each to Labs `keyword_overview`, the organic SERP, AI Mode and the ChatGPT scraper, inside the testing budget (§8).

**To add a language**, add a row to `LANGUAGES`, a pack beside `src/lib/locale/language/de.ts` (shape words, stop words, stemming, the searches, questions and tracked prompts ReachKit writes, the title words and banned patterns), a template file beside `src/lib/generate/templates/de.ts`, and its sentences under `src/lib/presentation/copy/keys/<language>/`. `tests/locale/` and `tests/generate/templates-de.test.ts` show what each must hold. Then add a site in that language to the panel and run it.

### The customer panel

`npm run panel -- --env-file ../../.env.local` runs every site of
`docs/walk/panel/sites.json` through a paying site's first pass (SPEC §0, owner 2026-10-07, #1304):
the site read, the market concluded with its terms, the searches seeded and asked, the knowledge
base, the rivals with their demand, and the topics. The first page is not written, no second pass
is started, and a first pass asks no tracked prompts. It runs on the box's local database and takes
only the two vendors' keys from the env file, so it writes nothing to production; a request to any
other host is refused. The site's own pages, and each concluded rival's home page (to check the
domain is the rival's, #1314), are read by the product's own fetcher at no cost.

It prints each site's checks as `pass`, `FAIL` or `review`, with the site's cost, and writes
`.review/walk/panel/<date>.json` and `<date>.md` after every site; `--recheck` reads the runs kept in `scripts/panel/runs/`. `review` is a result the code
cannot judge, listed for a person to read. It exits 0 only when every site ran and no check failed.

| Flag | Does |
|---|---|
| `--cap-cents <n>` | The whole run's ceiling. Default 100. A site is started only while the cap holds what a site has cost so far (30¢ before one has run); the rest are listed as not run. Past the cap every paid request is refused. |
| `--sites a.com,b.de` | Runs only these sites of the panel. |
| `--continue` | Keeps the sites that date's run already holds, counts their spend against the cap, and runs the rest. |
| `--recheck` | Buys nothing and starts no database: judges that date's stored results again with the checks as they are now. |
| `--date YYYY-MM-DD` | The run's two result files. Default today. |
| `--keep` | Leaves the local database up. |

A first pass costs about 30¢ a site, about 20¢ of it the search vendor's reads. Those reads are
kept in `scripts/panel/evidence/<domain>.json` and loaded by the next run, which buys only what the
changed code asks differently and the model's own calls, inside the vendor's 30-day windows. The
stored reads are from October 2026, so the next run buys them again at the full price. Commit
the evidence with the run. One database per worktree: do not run it beside `vitest --project db`,
the layout sweep or `npm run pass`.

To change the panel, edit `sites.json`: `country`, `language`, `kinds` (the kinds of business it
may be recorded as, D69), `market` (word roots of what the business is) and `place` are what the
checks hold a pass to, so they are facts about the business, never a pass's own output.

A site with a `place` is held to it (SPEC §6, D67, #1318): the pass stored that place, every
searched term and measured search names it or says "near me", Google's results were read from the
city where the vendor lists it, and a national chain is a rival only where one of the pass's own
results shows it. A site with no `place` fails where the pass stored one. The kind of business
recorded is one the panel allows.

**The vendor's city list** is `GET /v3/serp/google/locations/<country>`, free, and 19 MB for the
United States. A pass reads it once for a site that serves one place and keeps the city's name on
`sites.market.area`; clear `located` there to have the next pass read it again.

---

## 5. The kill switch

`KILL_SWITCH=true` stops the paid work: the cost seam (`src/lib/costs/index.ts`) refuses every
paid call, logged `cap_hit` with `"reason":"kill_switch"`, and `KILL_SWITCH_SCOPE` in
`src/jobs/kill-switch.ts` also stops those jobs before they write. It is not a maintenance mode:
sign-in, billing, hosted pages and the webhook keep working.

1. Set `KILL_SWITCH` to `true` on **all** Vercel targets.
2. **Redeploy.** `process.env` is parsed once at module load, so a running instance keeps the old
   value: *a flip is a redeploy*.
3. Confirm: a stopped job logs `"outcome":"stopped","by":"kill-switch"`, and the account shell shows
   the stopped notice.

To release it, the same three steps with `false`. A first pass the switch stopped is started by the
maintenance tick once it is off and three hours old. The flip writes no row; the log line is the only
record.

---

## 6. Mail

The From is `ReachKit <hello@reachkit.app>` (`MAIL_FROM`), and Reply-To is the same mailbox, which
must be one somebody reads. Resend's dashboard shows what left; the runtime log shows what did not.

**Resend → Domains → `reachkit.app`, and the DNS zone in Cloudflare** (the owner's):

| Record | What to check |
|---|---|
| DKIM | `resend._domainkey` TXT published, and Resend shows the domain **Verified** |
| SPF | the TXT on the return-path subdomain (`send.reachkit.app`) includes `include:amazonses.com`, never a second `v=spf1` on the root |
| Return path | the MX on `send.reachkit.app` pointing at Resend's feedback host; this is what makes SPF align for DMARC |
| DMARC | `_dmarc.reachkit.app` = `v=DMARC1; p=quarantine; pct=100` since 2026-12-30, with no report address: the daily reports to `hello@` made Gmail slow down forwarded mail (920 retries in 29 days). Rollback is `p=none` |
| BIMI | only after quarantine: TXT `default._bimi` = `v=BIMI1; l=https://reachkit.app/brand/mark-bimi.svg; a=;`. Gmail draws it only with a VMC or CMC (a paid, yearly owner decision), whose PEM goes to `public/brand/bimi.pem` and into `a=` |
| Inbound | Cloudflare Email Routing (MX `route{1,2,3}.mx.cloudflare.net`) forwards `hello@` and `remove@` to the owner and drops every other address, so a new public address needs its own forwarding rule first |

**Bounces and complaints** (owner or release QA, once per environment): Resend → Webhooks → Add
endpoint `https://<host>/api/mail/webhook` with the events `email.bounced`, `email.complained`,
`email.suppressed` and `suppression.added`, then paste its signing secret into `RESEND_WEBHOOK_SECRET`
on that Vercel target. Resend keeps bounced and complained addresses on its own list and refuses them at send time; the webhook
writes no row for a bounce, and a complaint writes the address's `opt_out`, so removing it at Resend never restarts marketing mail. A paying account's address gets `OWNER_EMAILS` one mail per cause, and a sign-in asked for by an address on Resend's list is refused on screen and mailed once as `sign-in-blocked`: confirm the customer by another channel, then remove the address at Resend → Suppressions, or change the account's email. `email_suppressions` is read only for `opt_out`. Smoke on dev: `suppressions.add` an address (free), ask for a sign-in link with it and see the notice; a normal address gets its link. A signed `email.bounced` test event is answered 200 and writes no row. A request with
a bad signature is answered 400.

The free sender picture is a Google account on `hello@reachkit.app` with `public/brand/mark-512.png`
as its photo, visible to Anyone, and 2-Step Verification on.

**Supabase → Authentication** (the owner's): Site URL is the app origin; the redirect allow-list
holds the product's sign-in address (`CONFIRM_PATH` in `src/lib/account/identity/addresses.ts`) on
each host; Email OTP expiry is 86400 s, which must equal `SIGNIN_LINK_TTL_H`.

---

## 7. When a deployment refuses to boot

`src/instrumentation.ts` runs the boot checks once per instance. Read the **runtime** log of the
failing deployment, not the build log: the last `boot_invariants` line names the check reached, and
the error after it names the binding, never a value.

1. **A binding:** confirm it exists on the target that failed. A value pasted on one target and not
   the other is the usual cause.
2. **`FixedClockRefused`:** unset `RK_FIXED_NOW`.
3. **`MissingJobsBindings`:** paste `INNGEST_SIGNING_KEY` and `INNGEST_EVENT_KEY` on that target.
4. **The build failed on the price:** the build log's `price_check` line. `PriceObjectMismatch` names
   the binding and the field: build a new price to that binding's spec and repoint it (`STRIPE_PRICE_ID`
   or `STRIPE_LIST_PRICE_ID`). `PriceObjectUnknown` names the binding whose price is not in the key's
   Stripe mode (§2). A Stripe outage logs `"outcome":"unchecked"` and
   the build goes on.
5. **Nothing in the log is a boot check:** is the Supabase project up (§2)?

---

## 8. The cost ledger

`fetches` is the source of truth for production spend, reachable only through `dbAdmin()`; the caps
are `CAPS` and `DAILY_PRODUCT_CEILING` in `src/lib/config/constants.ts`. The owner reads
the daily digest and `npm run costs` (› *Spend from the box*). For anything else, read the ledger in the Supabase
SQL editor, which runs above the grants:

```sql
-- today, product-wide (the figure the ceiling is checked against)
select fetches_spend_since(date_trunc('day', now() at time zone 'utc'));

-- where the money went, last 30 days
select source, sum(cost_cents) as cents, count(*) as calls
  from fetches
 where created_at >= now() - interval '30 days'
 group by 1 order by 2 desc;
```

`scans.cost_cents` and `drafts.cost_cents` are set by the database's triggers: each is the row's
`carried_cents` plus the sum of its `fetches` rows, a draft's calls counting on the draft and not the
scan. The figure `store_current_report` is passed is replaced by that sum. `scans.carried_cents` is what the scan a retry started from had spent. `drafts.carried_cents`
is history: spend from before 2026-10-17 that no ledger row names, and no code writes it.

**How the week's cap is shared.** One sum read off the ledger pays for the weekly pass, the Monday target SERPs, the market changes, the
topics' judgement, the changed-fact call and the hot offer. `WEEK_AFTER_C` and `PRICING_RESERVE_C` keep room for the later steps; a step short of room degrades
and states why. A refusal for funds is ledgered at 0¢ and named. Every ledger row names one site or segment, its activity, its draft, its outcome and the vendor's own charge.

**Google reads are queued.** A weekly pass reads Google through the vendor's normal queue, never live. A read still pending is not measured, and the
day that ended on it is asked again at the next tick while its date is open. A paid pass stops at its own 240 s ceiling; a new bound on how long a vendor call waits is an owner ruling with its p50 and p95.

**Retention.** An own or rendered page read keeps its html 30 days; every row stays. Each `account/daily`
batch in production lists at most 10 due reads (`fetches_html_due`), then reads one payload at a time
to write the facts and text a read lacks, never overwriting a kept row. It stops at 20 s or 4 MB of stored
payload, though a batch's first read goes through whatever its size, so one oversized read cannot stall it.
It then empties those reads' html once (`fetches_html_prune`). The log line is `page_html_pruned`
(`listed`, `derived`, `pruned`, `bytes` as stored, `ms`). Any failure writes one `ops_events` row of kind
`page_html_prune`, and the prune logs `backoff` and does nothing for 6 h. To stop it, revoke execute on
both functions from `service_role`: each run then fails soft into back-off. The daily check reports the
database's size against the plan's limit.
Emptied rows free space inside the table, which later reads fill (§9, Returning freed disk).

### Where the free pages and payments came from

An outreach link carries an allow-listed channel tag (`/?ref=linkedin`, list in
`src/lib/analytics/ref.ts`); a free page asked for from it stores the tag in `scans.ref`, and a payment
counts under the tag of the scan its site was provisioned from. Untagged or scanless reads `(none)`.

```sql
-- free pages by channel, last 30 days
select coalesce(ref, '(none)') as ref, count(*) as free_pages
  from scans
 where tier = 'first_page'
   and created_at >= now() - interval '30 days'
 group by 1 order by 2 desc;

-- paying accounts by the channel of the scan their site was bought from (one site per account)
select coalesce(s.ref, '(none)') as ref, count(*) as accounts
  from users u
  left join sites st on st.user_id = u.id
  left join scans s on s.id = st.provisioned_from_scan_id
 where u.stripe_subscription_id is not null
   and u.created_at >= now() - interval '30 days'
 group by 1 order by 2 desc;
```

### Product analytics

PostHog gets five server events that name no person. One is `web_vitals`: LCP, INP, TTFB, route, country, device and navigation type (`src/lib/analytics/index.ts`).

### Spend from the box

Paid calls a script makes from the box never reach `fetches`. Each appends a line to
**`/root/ops/reachkit/spend.jsonl`** through `appendSpend()` in `scripts/spend-log.mjs`, and a new
script that calls a vendor or a model calls it too. The file is created by the first paid call and is
not rotated.

**`rk-vendor-snapshot.timer`** runs `scripts/vendor-snapshot.mjs` hourly from the main checkout. It
appends to `/root/ops/reachkit/vendor-snapshots.jsonl` and logs to
`/root/ops/reachkit/log/vendor-snapshot.log`, reading free endpoints only: DataForSEO's
`appendix/user_data`, Anthropic's cost report when `.env.local` holds `ANTHROPIC_ADMIN_KEY` (made in
the Claude Console under Settings, Admin keys), and Vercel's billing charges with the Vercel CLI's
token (`/root/.local/share/com.vercel.cli/auth.json`). It mails `OWNER_EMAILS` at 50%, 80% and 100%
of the monthly Active CPU budget in that script; what it mailed is in
`/root/ops/reachkit/state/cpu-budget.json`. It also keeps the month's requests and transfer and the names on the
project, for *Limits* below. It writes nothing to the database. To recreate it, as root,
write these two units, then `systemctl daemon-reload && systemctl enable --now rk-vendor-snapshot.timer`:

```ini
# /etc/systemd/system/rk-vendor-snapshot.service
[Unit]
Description=ReachKit ops - what the vendors billed, read every hour (issue 1408)
After=network-online.target
Wants=network-online.target
[Service]
Type=oneshot
User=root
WorkingDirectory=/root/ops/reachkit
Environment=HOME=/root
Environment=PATH=/usr/local/bin:/usr/bin:/bin
ExecStart=/usr/bin/node /root/projects/reachkit/scripts/vendor-snapshot.mjs
StandardOutput=append:/root/ops/reachkit/log/vendor-snapshot.log
StandardError=append:/root/ops/reachkit/log/vendor-snapshot.log

# /etc/systemd/system/rk-vendor-snapshot.timer
[Unit]
Description=ReachKit ops - hourly vendor billing snapshot (issue 1408)
[Timer]
OnCalendar=hourly
Persistent=true
AccuracySec=1min
[Install]
WantedBy=timers.target
```

**`npm run costs`** prints billed beside recorded for today and the last 7 days, the Vercel
Active CPU block and the Vercel limits. The box's `.env.local` has no real database key, so production's side is read by
running this in the SQL editor, saving the JSON array, and passing `npm run costs -- --ledger <file>`:

```sql
select coalesce(jsonb_agg(d), '[]'::jsonb) from (
  select (created_at at time zone 'utc')::date as day, source,
         sum(cost_cents) as cost_cents, sum(billed_cents) as billed_cents
    from fetches
   where created_at >= date_trunc('day', now() at time zone 'utc') - interval '7 days'
     and (cost_cents > 0 or billed_cents > 0)
   group by 1, 2
) d;
```

Each customer's 30 days with its margin, the week by activity with its failed calls, and last month's fixed costs print
when this query's one JSON value is saved and passed as `npm run costs -- --customers <file>`. The margin uses the
sign-up day's price until `price_cents` is filled in from Stripe. A day by site is in `cost_site_day`; one article's or scan's cost is its
own `cost_cents`:

```sql
with today as (select (now() at time zone 'utc')::date as d),
spent as (
  select site_id, sum(judged_cents) as cents, sum(judged_cents) filter (where vendor = 'anthropic') as ai
    from cost_site_day, today where day > d - 30 and site_id is not null group by 1 having sum(judged_cents) > 0
),
calls as (
  select f.site_id, f.scan_id, f.draft_id, f.activity, f.cost_cents, coalesce(f.billed_cents, f.cost_cents) as cents
    from fetches f, today
   where f.created_at >= (d - 29)::timestamp at time zone 'utc' and (f.cost_cents <> 0 or f.billed_cents <> 0)
),
pages as (
  select k.site_id, sum(k.cents) as cents, r.meta->>'correction' is not null as edit,
         r.state <> 'generating' and r.meta->>'test' is distinct from 'true'
           and r.cost_cents - r.carried_cents - sum(k.cost_cents) < 0.0001 as counts
    from calls k join drafts r on r.id = k.draft_id group by k.site_id, r.id
),
weeks as (
  select k.site_id, sum(k.cents) as cents, s.cost_cents - s.carried_cents - sum(k.cost_cents) < 0.0001 as counts
    from calls k join scans s on s.id = k.scan_id
   where k.draft_id is null and k.activity <> 'draft' and s.tier = 'weekly' and s.status in ('done', 'degraded', 'failed')
   group by k.site_id, s.id
)
select jsonb_build_object(
  'customers', (select coalesce(jsonb_agg(c), '[]') from (
    select s.domain, u.stripe_subscription_id is not null and not s.is_test as paying, u.created_at as since,
           least(30, d - (s.created_at at time zone 'utc')::date + 1) as days,
           p.cents as cost_cents, coalesce(p.ai, 0) as ai_cents, null as price_cents,
           (select coalesce(sum(cents), 0) from pages where site_id = s.id and not edit) as articles_cents,
           (select coalesce(sum(cents), 0) from pages where site_id = s.id and edit) as edits_cents,
           (select coalesce(sum(cents), 0) from calls where site_id = s.id and draft_id is null and activity = 'draft') as loose_cents,
           (select count(*) from pages where site_id = s.id and counts and not edit) as articles,
           (select avg(cents) from pages where site_id = s.id and counts and not edit) as article_cents,
           (select count(*) from weeks where site_id = s.id and counts) as weeklies,
           (select avg(cents) from weeks where site_id = s.id and counts) as weekly_cents
      from spent p join sites s on s.id = p.site_id join users u on u.id = s.user_id, today) c),
  'activities', (select coalesce(jsonb_agg(a), '[]') from (
    select activity, sum(estimated_cents) as estimated_cents, sum(billed_cents) as billed_cents, sum(failed_calls + timeout_calls) as failed
      from cost_site_day, today where day > d - 7 group by 1 order by 2 desc) a),
  'fixed', (select coalesce(jsonb_agg(v), '[]') from (
    select vendor, billed_cents, currency from vendor_days, today
     where kind = 'fixed' and day = (date_trunc('month', d) - interval '1 month')::date order by 1) v)
);
```

`vendor_days` is written by one job, `account/daily`'s `vendor-days` step. It holds a `fixed` row a
month for Vercel, Supabase, the job platform and Resend with no figure; a figure learned from their dashboards is written into that row by hand in the SQL editor.

### Limits

All customers' websites run in one Vercel project and one database. `npm run costs` prints the Vercel rows
and warns at 75%; the daily check reads the database size and the connections; the weekly review reports them all.

| Limit | Now | Raise at | How |
|---|---|---|---|
| Requests | 1 million a month, with Pro | 750,000 | Vercel, Billing, Flat Rate CDN: $20 a month holds 10 million, $100 holds 50 million, $300 holds 150 million. Past the limit sites stay up and Vercel moves us up a tier the next cycle |
| Transfer | 1 TB a month, with Pro | 750 GB | the same tiers; each paid one holds 50 TB |
| Names on the project | 100,000, a soft limit | 75,000 | ask Vercel support |
| Names added | 120 an hour, the team | 90 in one hour | ask Vercel support; until then spread the adds over hours |
| Database size | 8 GB, with Pro | 6 GB | Supabase, Organization, Billing: turn the Spend Cap off, and the disk grows by itself at $0.125 a GB a month. With the cap on it stays at 8 GB, and a full disk is read-only |
| Connections | the compute size's: 60 on Micro, 90 on Small, 120 on Medium | 75% of `max_connections` | Supabase, Project Settings, Compute and Disk: the next size up, about $15 a month for Small, $60 for Medium. It restarts the database, so not 07:30–08:30 UTC |
| On-demand spend | $80 a month, warns only | each warning | find the cause with `npm run costs`; a higher amount is the owner's |

---

## 9. The database

### Migrations

`supabase/migrations/` holds them, applied in filename order. `00000000000001_baseline.sql` is the whole
schema, as every migration up to `20261228100000` built it: it builds a new database and is never run on production, and a
change is a new file beside it, never an edit to it. **There is no migration tool.** A
migration reaches the live project by hand, through the Supabase SQL editor or the connector's
`execute_sql`; its `apply_migration` records a version of its own that matches no file:

1. An expand-only migration is applied before the deploy whose code reads it; any other after the
   target deploy is READY.
2. Paste the file into the SQL editor on the `reachkit` project, one migration per run, oldest first.
3. Once it has succeeded, record it in a run of its own (`concurrently` fails in a shared one):
   `insert into supabase_migrations.schema_migrations (version, name, statements, created_by)
   values ('<version>', '<name>', array['supabase/migrations/<version>_<name>.sql'], 'by hand');`
4. Re-read the **security and performance advisors**. A finding not in the table below is new and
   gets a row in the same change that answers it.

**What is applied:** `select version, name from supabase_migrations.schema_migrations order by version
desc`. The baseline stands for every row of `20261228100000` and earlier; those rows stay, and the files behind them
are in git. A later file is applied when a row carries its version and name.
`version` is the key, so a new file takes a version no other file has.

Verify a migration against a throwaway database first, never one a run is using:

```sh
psql -h 127.0.0.1 -U reachkit -d postgres -c "create database reachkit_check"
for f in $(ls supabase/migrations/*.sql | sort); do
  psql -h 127.0.0.1 -U reachkit -d reachkit_check -v ON_ERROR_STOP=1 -q -f "$f" || echo "FAILED: $f"
done
psql -h 127.0.0.1 -U reachkit -d postgres -c "drop database reachkit_check"
```

### Changing a large table

Any statement on `fetches`, or on any table over 50 MB, ships with its cost in the PR body:
buffers touched × 8 KB ÷ 5 MB/s × calls a day.

1. Measure it on the substrate (below), seeded at N and at 4N rows with production-sized payloads
   (about 60 KB each), with `explain (analyze, buffers)`. The figure is buffers, not milliseconds:
   buffers do not depend on the hardware.
2. A statement whose buffers grow with the table, or that reads TOAST it does not need, does not ship.
3. A jsonb operator over `payload` (`?`, `->`, `#>`, `@>`) is never a filter.
4. DDL against `fetches` runs with `set lock_timeout = '3s'`. An index on it is built `concurrently`,
   in its own migration file.

### Returning freed disk

The nightly prune needs no rewrite: autovacuum marks what it empties reusable, and new reads fill it.
Only a bulk emptying, such as a backlog or a shorter retention, leaves disk the table will not refill
soon. `vacuum (full, analyze) public.fetches` was run once for that, on 2026-12-23: the table went from
358 MB to 59 MB, the database from 469 MB to 170 MB, and all 15,621 rows stayed.

Repeat it only when no read is due for pruning and `toast` here is over twice `live`:

```sql
-- a TOAST chunk is about 2 kB; no payload is read
select pg_size_pretty(pg_relation_size(t.relid)) as toast, pg_size_pretty(t.n_live_tup * 2048) as live
  from pg_class c join pg_stat_all_tables t on t.relid = c.reltoastrelid
 where c.oid = 'public.fetches'::regclass;
```

It locks the table against reads and writes until it ends, so each run needs the owner's yes, no active
statement on the table, and a time outside 07:30–08:30 UTC and Sunday 20:00 to Monday 09:00 UTC.

### Advisor findings — the standing dispositions

| Finding | Disposition |
|---|---|
| `rls_enabled_no_policy` on the tables in `public` | **By design.** Every table is the service client's alone (`dbAdmin()`); none carries a policy or a grant for a session |
| `auth_leaked_password_protection` | **Not applicable.** There are no passwords; this WARN is expected on every run |
| `unindexed_foreign_keys` on columns referencing `scans` | **Accepted.** The account purge and `src/lib/free-page/forget.ts` delete `scans` rows, and each reads `fact_changes`, `market_changes`, `page_verdicts` and `sites` once. Revisit when that is felt |
| `unindexed_foreign_keys` on `publications_merged_into_fkey` | **Accepted.** No `publications` row is deleted and no query filters by `merged_into`. Revisit when one does: a partial index `where merged_into is not null` |
| `no_primary_key` on `job_days` | **By design.** A primary key cannot hold the nullable `site_id`; the unique index `job_days_key (job_id, day, site_id) nulls not distinct` is the row's identity |
| `unused_index` | **Kept.** Traffic is small; each index backs a uniqueness rule or a query that needs it at volume |
| `no_primary_key` in `archive` and `backup_20261005` | **Not v3's schema.** Dated snapshot copies, read by hand; they go when the owner retires them |

### The substrate

`scripts/db-substrate/` is the local Postgres + PostgREST + postgres-meta stack the `db` and
`layout` suites talk to; its `README.md` is the detail.

```sh
eval "$(scripts/db-substrate/up.sh)"         # one worktree, one database
npx vitest run --project db --maxWorkers=1   # exception path only; `schema · RLS` runs it in CI
scripts/db-substrate/down.sh                 # the moment the suite finishes
```

It does not start PostgreSQL. Stop the stack before removing a worktree; `down.sh --orphans` finds every stack
whose directory is gone. To put the box's tools back after a reboot:

```sh
# PostgREST, pinned to the version up.sh pins its image to (v16.2), outside every worktree.
curl -sL -o /tmp/pgrst.tar.xz \
  https://github.com/PostgREST/postgrest/releases/download/v16.2/postgrest-v16.2-linux-static-x86-64.tar.xz
tar -xJf /tmp/pgrst.tar.xz -C /tmp && install -m 755 /tmp/postgrest /root/ops/bin/postgrest
export POSTGREST_BIN=/root/ops/bin/postgrest

# postgres-meta's install directory; a dangling symlink makes up.sh die on `mkdir: Already exists`.
mkdir -p /root/tmp/reachkit-pgmeta && ln -sfn /root/tmp/reachkit-pgmeta /tmp/reachkit-pgmeta
```

### Backups and restore

**The project is on Supabase Pro: 7 daily backups, no point-in-time recovery** (ruling 108,
2026-11-29). A migration adds, or drops only what a read proves unused; none drops `refunds` or `renewal_refunds`. A data fix is reversible and release QA reviews it before it runs.
No publication row is deleted, and recovery is roll-forward only. No restore drill is due. Treat every statement typed against `kleepxxddbcnfsfwudoe` as unrecoverable past the
last daily backup.

**Restoring** is the owner's: **Database → Backups → Scheduled**, pick a day; it replaces the whole
database. PITR is a paid add-on and the owner's
(**Project Settings → Add-ons → Point-in-Time Recovery**); enabling it stops the daily backups, and
it is not covered by the Spend Cap. Either restore takes the project, and every website with it, offline while it runs. A PITR restore is in place; a restore into a fresh project is
**Duplicate Project**.

**Proposed to the owner: point-in-time recovery at 25 paying websites.** About $100 a month for 7 days of
recovery. It cuts what a bad day can lose from up to a day to about two minutes. Not bought.

**To bring customers' websites back after a bad day:** `KILL_SWITCH` on (§5) and redeploy, so nothing is written meanwhile;
restore as above; open one homepage and one article; then the switch off and redeploy. The names stay on the Vercel
project through a restore. A page published after the restore point is gone from the database, so its address answers 404 until it is written again.

**After restoring a backup older than the last re-score**, first run `select count(*) from scans where jsonb_typeof(report) <> 'null' and (report->>'version')::int is distinct from <REPORT_VERSION>;`: older reports then read as no report and no build can lift them, so above 0 the way back is to revert the commit that deleted the upgrade chain.

**Taking a dump** (`DATABASE_URL` from the owner's shell):

```sh
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-privileges \
  -n public -n auth \
  --file "reachkit-$(date -u +%Y%m%dT%H%M%SZ).dump"
```

Name the schemas: a bare `pg_dump` reaches internal schemas and errors, and `public` alone restores
rows nobody can sign in to. Keep the file off the box; it holds every customer's data.

**The drill**, against a local scratch database, never the live project:

1. Take a fresh dump.
2. `psql -h 127.0.0.1 -U reachkit -d postgres -c "create database reachkit_restore_drill"`.
3. `pg_restore --no-owner --no-privileges --dbname "<scratch url>" reachkit-<stamp>.dump`.
4. Compare row counts of `users`, `sites`, `scans`, `drafts`, `publications`, `leads`, `fetches`
   with the source, and `select tablename, policyname from pg_policies where schemaname = 'public'`.
5. Point a local `next dev` at the scratch database, sign in, open `/app`.
6. Drop the scratch database and delete the dump copies. Record the date, size and restore time on
   the backups issue (#334).

**Restoring for real** from a dump: flip `KILL_SWITCH` (§5) and redeploy, restore, verify, release.
Everything after the dump is lost.

---

## 10. Quick reference

| Situation | Go to |
|---|---|
| the site is 500ing | §7 — the runtime log's last `boot_invariants` line |
| every page 500s and nothing changed | §2 — is the Supabase project up? |
| nothing has published for days | §4 — is the Inngest app registered? |
| a limit is near, or a budget warning came | §8 *Limits* |
| customers' websites are down | §4 *The website alarm*, then §9 *Backups and restore* if data is lost |
| spend looks wrong | §8 — `fetches` is the truth |
| stop the spend now | §5 — `KILL_SWITCH=true` on every target, **then redeploy** |
| a key leaked | §3 — mint, paste both targets, redeploy, verify, revoke |
| the first live payment, or a Stripe setting | §2 *Stripe dashboard* |
| a migration needs to reach production | §9 — by hand, through the SQL editor |
| production is serving a bad build | §1 — **roll forward**; never promote an older deployment |
| "is not readable by this build" in a log | §1 — an older build is reading a newer report; deploy `main` |
| a check sits in *queued* for hours | §1 *Where CI runs* — a workflow regressed to a self-hosted label; fix its `runs-on` |
