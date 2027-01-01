// BUILD §4.3, SPEC §5 — the closed shape of setup's one submit, and the one write path into setup completion.
// The writes are a declared interface, so the refusal order is decided here and testable without a database:
// `_setup/store.ts`'s `liveSetupStore()` is the implementation every founder gets.
import { hasActiveAccess } from "@/lib/account/billing";
import { namesNoPlace } from "@/lib/locale/place";
import { registrableDomain } from "@/lib/market/rivals/domains";
import { claimFreeHost } from "@/lib/publish/setup/free-host";

/** What saving Site sends. No field carries a cadence, a cap or a model choice. */
export interface SetupSubmission {
  domain: string;
  /** The country and language the founder left the question on, as `localeKey` spells it. Absent, it is what the website says. */
  locale?: string;
  /** The city or area the business serves; empty is their answer that it sells nationally or online, absent is no answer. */
  place?: string;
  /** The browser's own IANA zone, stored only while the site has none; `null` where it reported none. */
  timezone: string | null;
  /** The name a tab opened before it was fixed still sends: its DNS line may already be added, so it is kept where it can be. */
  label?: string;
}

export type SetupRefusal = "no_active_access" | "already_complete" | "not_a_domain" | "invalid_domain" | "website_held" | "not_a_place";

export type SetupResult = { ok: true; siteId: string } | { ok: false; refused: SetupRefusal };

/** Whether setup has been submitted for this account. The one predicate
 *  every account route consults; there is no second copy. */
export type SetupProgressState =
  | { complete: false; siteId: string; paidAt: Date }
  /** `homepage` where we keep the site's homepage, which has no step after the first. */
  | { complete: true; siteId: string; completedAt: Date; homepage?: true };

/** The writes and reads completing setup needs, declared where they are used and implemented in `_setup/store.ts`. */
export interface SetupStore {
  resolvesInDns(host: string): Promise<boolean>;
  /** Puts the website on the account's site, unless it has a customer: then the site is left as it was, and `false`. */
  claimWebsite(a: { userId: string; siteId: string; domain: string }): Promise<boolean>;
  /** Whether another site already serves at this host (SPEC §5). */
  hostnameTaken(a: { hostname: string; siteId: string }): Promise<boolean>;
  /** The address the site already holds, from an earlier setup; `null` for none. */
  heldHost(siteId: string): Promise<string | null>;
  readProgress(userId: string): Promise<SetupProgressState>;
  /** The answers, the destination, then the stamp; a finish that failed part-way is finished by the next press. */
  commitSetup(a: { siteId: string; submission: SetupSubmission; hostname: string }): Promise<void>;
  enqueueDeepPass(siteId: string): Promise<void>;
  /** The draft tick's per-site event for the first page, so a pass that
   *  ended before the finish still leaves a first draft. */
  enqueueFirstDraft?(siteId: string): Promise<void>;
  /** The onboarding mails, for a pass that ended before the finish. */
  sendOnboardingMails?(siteId: string): Promise<unknown>;
}

/** The account's progress where its site has paid access, else `null`: an account with no site row
 * has not been provisioned and so has no access. */
async function paidProgress(store: SetupStore, userId: string): Promise<SetupProgressState | null> {
  const progress = await store.readProgress(userId).catch(() => null);
  return progress !== null && (await hasActiveAccess(progress.siteId)) ? progress : null;
}

/**
 * Access first (a founder without it is told that, not that their address is wrong), then
 * completion (a second submit starts no second pass), then the address and the place. The completion is
 * committed before the pass is enqueued, and a failed enqueue leaves the founder complete.
 */
export async function completeSetup(
  store: SetupStore,
  a: { userId: string; submission: SetupSubmission }
): Promise<SetupResult> {
  const progress = await paidProgress(store, a.userId);
  if (progress === null) return { ok: false, refused: "no_active_access" };
  if (progress.complete) return { ok: false, refused: "already_complete" };

  const domain = registrableDomain(a.submission.domain);
  if (domain === null) return { ok: false, refused: "not_a_domain" };
  if (namesNoPlace(a.submission.place ?? "")) return { ok: false, refused: "not_a_place" };
  if (!(await store.resolvesInDns(domain))) return { ok: false, refused: "invalid_domain" };

  const { siteId } = progress;
  if (!(await store.claimWebsite({ userId: a.userId, siteId, domain }))) return { ok: false, refused: "website_held" };
  const submission = { ...a.submission, domain };
  const committed = await claimFreeHost({
    domain,
    ...(submission.label === undefined ? {} : { label: submission.label }),
    held: await store.heldHost(siteId),
    taken: (hostname) => store.hostnameTaken({ hostname, siteId }),
    claim: (hostname) => store.commitSetup({ siteId, submission, hostname }),
  });
  if (!committed) return { ok: false, refused: "invalid_domain" };

  await startPass(store, siteId);
  // The pass may already have ended while the site was unselected; the tick's key keeps this to one draft.
  await store.enqueueFirstDraft?.(siteId).catch((error: unknown) => {
    console.warn(JSON.stringify({ event: "first_draft_enqueue_failed", siteId, detail: String(error) }));
  });
  await store.sendOnboardingMails?.(siteId);

  return { ok: true, siteId };
}

/** How many times one submit sends the pass before leaving it to the maintenance backstop. */
const ENQUEUE_ATTEMPTS = 3;

/** The bounded send of the onboarding pass. Never throws: the founder's answers are already on disk. */
async function startPass(store: SetupStore, siteId: string): Promise<void> {
  for (let attempt = 1; attempt <= ENQUEUE_ATTEMPTS; attempt += 1) {
    try {
      await store.enqueueDeepPass(siteId);
      return;
    } catch (error) {
      console.warn(JSON.stringify({ event: "deep_pass_enqueue_failed", siteId, attempt, detail: String(error) }));
    }
  }
}
