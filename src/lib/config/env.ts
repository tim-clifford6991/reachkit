// src/lib/config/env.ts — every deployment binding, parsed and validated at module load.
//
// A missing or malformed binding throws at boot: there is no default and no
// fallback, so a deployment cannot start half-configured. Imports `zod` and
// `./now` (for `isRealDeployment()`, the one definition of "a deployment
// customers reach"); `./now` imports nothing, so this module still sits at the
// bottom of the graph.
import { z } from "zod";
import { isRealDeployment } from "./now";

// `HOSTED_EDGE_CNAME_TARGET` is the hostname a customer points
// `content.{their-domain}` at: one deployment-scoped hostname, so a binding
// rather than a constant.
//
// `SUPABASE_SERVICE_ROLE_KEY` is the one name for the service role, with no
// alias. `DATABASE_URL` is not a member: no module under `src/` reads it; it
// is the migration and test tooling's binding.
//
// **The jobs platform's two bindings.** Without them a deployment starts,
// serves every screen, and cannot run a single job — the hourly crons never
// tick and nothing says so. The SDK still reads them from `process.env` for
// itself (`src/jobs/client.ts` passes neither); this schema adds the
// declaration, the validation, and the refusal below.
//
// They are `.optional()` because the required set is what *every* process
// must carry, and the processes that are not deployments — a local `next dev`,
// a local production build, the layout suite's build and server in CI — run no
// jobs and reach no queue. What a real deployment must carry is asserted by
// `assertJobsBindings()` below, which the one boot path calls: on Vercel, a
// missing key does not start the process.
//
// No `.default(...)` anywhere, and every `.optional()` is a named exception
// that says why beside it.
const schema = z.object({
  SUPABASE_URL: z.url(),
  SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  STRIPE_SECRET_KEY: z.string().min(1),
  STRIPE_WEBHOOK_SECRET: z.string().min(1),
  // The old €49 launch Price, no longer sold: bound so its existing subscribers still read as launch customers.
  STRIPE_PRICE_ID: z.string().min(1),
  // The one Price sold; in the launch it carries `LAUNCH_COUPON_ID`.
  STRIPE_LIST_PRICE_ID: z.string().min(1),
  // The owner's test customer pays through Stripe's test mode with these three. `.optional()` and blank allowed: a missing
  // or wrong one is named on the owner's page and never stops a boot.
  STRIPE_TEST_SECRET_KEY: z.string().trim().optional(),
  STRIPE_TEST_LIST_PRICE_ID: z.string().trim().optional(),
  STRIPE_TEST_WEBHOOK_SECRET: z.string().trim().optional(),
  RESEND_API_KEY: z.string().min(1),
  // **The mailbox every ReachKit mail comes from.** Bound rather than derived
  // from the app URL, because a preview's app URL is a `*.vercel.app` host
  // that is not a verified sending domain.
  //
  // `z.email()` because a malformed From is a mail nobody receives and an
  // error nobody sees until the vendor refuses it, one send at a time; the
  // boot is where that is worth failing. Required with no fallback —
  // `optout.invalid` tells a reader to *reply* to a ReachKit mail, so this
  // must be a real mailbox somebody reads, and a deployment that cannot name
  // one has no business sending.
  //
  // Not server-only: it is printed in the header of every mail we send,
  // which is the opposite of a secret.
  MAIL_FROM: z.email(),
  DATAFORSEO_LOGIN: z.string().min(1),
  DATAFORSEO_PASSWORD: z.string().min(1),
  ANTHROPIC_API_KEY: z.string().min(1),
  INNGEST_SIGNING_KEY: z.string().min(1).optional(),
  INNGEST_EVENT_KEY: z.string().min(1).optional(),
  // Every server key is derived from it, so a short one is refused at boot; the previous root may stay short until it is dropped.
  IP_HASH_SALT: z.string().min(32, "IP_HASH_SALT must be at least 32 characters"),
  // The root before the last rotation: it only opens and verifies what was sealed or signed under it.
  IP_HASH_SALT_PREVIOUS: z.string().min(1).optional(),
  // Boolean-ish.
  KILL_SWITCH: z.stringbool(),
  // A comma-separated list.
  OWNER_EMAILS: z
    .string()
    .min(1)
    .transform((value) => value.split(",").map((entry) => entry.trim()))
    .pipe(z.array(z.email()).min(1)),
  NEXT_PUBLIC_APP_URL: z.url(),
  HOSTED_EDGE_CNAME_TARGET: z.string().min(1),
  // **The two bindings the customer's own subdomain needs** (SPEC §5): on save
  // the app adds the hostname to the project's domain list through the Vercel
  // Domains API with our server-only token. A hostname that is never added is
  // a customer CNAME answered by the platform's own 404, so these are what
  // stand between a pointed record and a served page.
  //
  // `.optional()` for the reason the two jobs bindings are: the processes
  // that are not deployments add no domain to any project. A deployment that
  // carries neither attaches nothing, and the destination stays "waiting for
  // DNS", which is what it honestly is; nothing here fabricates a live one.
  // `src/lib/vendors/vercel/domains.ts` is the one reader.
  VERCEL_API_TOKEN: z.string().min(1).optional(),
  // The project the customer's hostname is added to. An identifier rather
  // than a secret — it names a project, it does not open one — so it is
  // not in the server-only set below.
  VERCEL_PROJECT_ID: z.string().min(1).optional(),
  // The team that owns that project. A token is refused with 403 for a
  // team-owned project unless the call names the team, so every Domains API
  // call carries it as `?teamId=`. An identifier, not a secret.
  VERCEL_TEAM_ID: z.string().min(1).optional(),
  // Product events through PostHog: the project's own ingestion key and the
  // region's address. `.optional()`: a process that is not a deployment
  // records nothing, and a deployment carrying neither captures nothing rather
  // than refusing to boot. An analytics binding is never what stands between
  // a customer and a scan.
  POSTHOG_API_KEY: z.string().min(1).optional(),
  POSTHOG_HOST: z.url().optional(),
  // One generated `*.vercel.app` host the middleware treats as a customer's
  // hosted host, so the hosted blog can be walked with no domain and no DNS
  // record. A dev/preview testing aid only: `.optional()` because no process
  // needs it, and the middleware ignores it on production and when it names
  // the app's own host.
  HOSTED_TEST_HOST: z.string().min(1).optional(),
  // The key that reads Anthropic's cost report, so `vendor_days`
  // holds what the model was billed beside what was estimated. The key the
  // product calls the model with cannot read it. `.optional()`: without it AI
  // spend is shown as estimated, and nothing else changes.
  ANTHROPIC_ADMIN_KEY: z.string().min(1).optional(),
  // The mail vendor's webhook signing secret. `.optional()`: without it every
  // webhook is refused, and mail goes out as before.
  RESEND_WEBHOOK_SECRET: z.string().min(1).optional(),
  // The box's token for `/api/ops/trigger`, never the event key. `.optional()`: unset, every call is refused.
  BOX_TRIGGER_SECRET: z.string().min(1).optional(),
  // ReachKit verifies every hosted host in Search Console under its own
  // account. The binding is the service-account key JSON, or a JSON array of
  // them: Search Console holds 1,000 properties per account, so the array is
  // the pool. `.optional()`: without it the weekly pass reads no engine, and
  // the ladder shows only the steps ReachKit can prove from its own rows
  // (`src/lib/vendors/gsc`).
  GOOGLE_SEARCH_CONSOLE_KEYS: z.string().min(1).optional(),
  // The Google sign-in a founder connects their own account with. `.optional()`: without both, no connection is drawn or read.
  GOOGLE_OAUTH_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_OAUTH_CLIENT_SECRET: z.string().min(1).optional(),
  // Whether customers may connect Search Console. `.optional()`: absent is closed, until Google has verified the sign-in.
  GOOGLE_SEARCH_CONSOLE_OPEN: z.stringbool().optional(),
  // Whether customers may connect their Business Profile. `.optional()`: absent is closed, until Google has also granted API access.
  GOOGLE_BUSINESS_PROFILE_OPEN: z.stringbool().optional(),
  // The one account of ours that may connect while either is closed, for Google's review.
  GOOGLE_REVIEW_ACCOUNT: z.email().optional(),
  // The sites whose live and waiting articles on old research are researched again: domains, comma-separated, never every site, as each holds a writing slot while it reads. `.optional()`: absent, none is and nothing is spent.
  RESEARCH_AGAIN_SITES: z
    .string()
    .min(1)
    .transform((value) => value.split(",").map((entry) => entry.trim().toLowerCase()))
    .refine((sites) => sites.every((site) => /^[^\s*/]+\.[^\s*/]+$/.test(site)), "domains only")
    .optional(),
  // The live demo's site: ReachKit's own domain. `.optional()`: unset, only the demo fails, never the boot.
  DEMO_DOMAIN: z.string().min(1).optional(),
});

export type Env = z.infer<typeof schema>;

// The closed set of secrets whose access throws if the module is evaluated in
// a client bundle; nothing outside it is guarded. `dbAdmin()` carries the
// analogous build-time guard for its own secret.
const SERVER_ONLY_KEYS = [
  "SUPABASE_SERVICE_ROLE_KEY",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "STRIPE_TEST_SECRET_KEY",
  "STRIPE_TEST_WEBHOOK_SECRET",
  "RESEND_API_KEY",
  "DATAFORSEO_PASSWORD",
  "ANTHROPIC_API_KEY",
  "IP_HASH_SALT",
  "IP_HASH_SALT_PREVIOUS",
  // A signing key proves a request to `/api/jobs` came from the platform and
  // an event key puts work on the queue.
  "INNGEST_SIGNING_KEY",
  "INNGEST_EVENT_KEY",
  // A token that can add a domain to our project.
  "VERCEL_API_TOKEN",
  // An ingestion key writes events.
  "POSTHOG_API_KEY",
  // An admin key reads the organisation's billing.
  "ANTHROPIC_ADMIN_KEY",
  // A signing secret is what makes a forged bounce unacceptable.
  "RESEND_WEBHOOK_SECRET",
  // A token that starts a paid first pass or test write.
  "BOX_TRIGGER_SECRET",
  // A service-account key that acts on every verified host.
  "GOOGLE_SEARCH_CONSOLE_KEYS",
  // With a founder's refresh token it reads their Search Console and their Business Profile.
  "GOOGLE_OAUTH_CLIENT_SECRET",
] as const satisfies readonly (keyof Env)[];

const serverOnlyKeySet: ReadonlySet<string> = new Set(SERVER_ONLY_KEYS);

function isClientBundle(): boolean {
  // The lexical property a bundler-free runtime can observe: `window`
  // exists in a browser (or a browser-like test environment) and never in
  // a Node.js process. A runtime guard on *access*, independent of the
  // build-time guard on `dbAdmin()`'s own import.
  return typeof window !== "undefined";
}

function parseEnv(): Env {
  const result = schema.safeParse(process.env);
  if (!result.success) {
    throw new Error(
      `src/lib/config/env.ts: invalid or missing environment binding(s):\n${result.error.message}`
    );
  }
  return result.data;
}

/** Every name the schema declares, present or not. Iterating the *parsed*
 *  object instead would leave an unset `.optional()` binding without a key
 *  and therefore without its server-only guard — the guard would then hold
 *  on the deployments that set the binding and not on the others, and
 *  `Object.keys(env)` would change shape with the environment. */
const BINDING_KEYS = Object.keys(schema.shape) as (keyof Env)[];

function freezeWithGuards(parsed: Env): Readonly<Env> {
  const target = {} as Env;
  for (const key of BINDING_KEYS) {
    const isServerOnly = serverOnlyKeySet.has(key);
    Object.defineProperty(target, key, {
      enumerable: true,
      configurable: false,
      get(): Env[typeof key] {
        if (isServerOnly && isClientBundle()) {
          throw new Error(
            `src/lib/config/env.ts: "${key}" is server-only and cannot be read from a client bundle.`
          );
        }
        return parsed[key];
      },
    });
  }
  return Object.freeze(target);
}

export const env: Readonly<Env> = freezeWithGuards(parseEnv());

/** A real deployment that carries no jobs bindings. Names the bindings that
 *  are missing and never a value — nothing here reads one. */
export class MissingJobsBindings extends Error {
  constructor(readonly missing: readonly string[]) {
    super(
      `${missing.join(" and ")} ${missing.length === 1 ? "is" : "are"} not set. ` +
        "This deployment serves /api/jobs, so without them the platform cannot " +
        "verify a delivery and this process cannot put work on the queue: the " +
        "hourly ticks never run and nothing says so. Set them on this environment."
    );
    this.name = "MissingJobsBindings";
  }
}

/**
 * The boot invariant. Throws when a real deployment is missing either jobs
 * binding; silent everywhere else.
 *
 * `src/instrumentation.ts` calls it — the one boot path, run once per server
 * instance before that instance answers anything. Local and needing nobody,
 * like the clock check it sits beside: a deployment that could not run a job
 * is a deployment that has quietly stopped publishing, and it fails at boot
 * rather than at the first tick nobody is watching.
 */
export function assertJobsBindings(): void {
  if (!isRealDeployment()) return;
  const missing = (["INNGEST_SIGNING_KEY", "INNGEST_EVENT_KEY"] as const).filter(
    (name) => env[name] === undefined
  );
  if (missing.length > 0) throw new MissingJobsBindings(missing);
}
