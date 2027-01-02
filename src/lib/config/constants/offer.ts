// src/lib/config/constants/offer.ts — the launch offer: when the sale ends, its price, the money back, the founder places. Imports nothing.

/** The first instant after the Founding 20 Launch (`PRICE_EUR_CENTS`); a checkout started from it is sold the list price. */
export const FOUNDING_ENDS_AT = "2027-01-16T00:00:00Z" as const;
/** What a new customer pays a month once the launch has ended. */
export const LIST_PRICE_EUR_CENTS = 7900 as const;
/** The Stripe coupon, 3000 cents off forever, that sells the list Price at `PRICE_EUR_CENTS` in the launch; made by hand in both modes, its name is the line Stripe's page shows. */
export const LAUNCH_COUPON_ID = "launch-offer" as const;
/** What a business with no website pays a month for the site, beside its pages plan; the launch coupon never touches it. */
export const SITE_PRICE_EUR_CENTS = 2900 as const;
/** Every buyer may ask for their first payment back this many days after it, refunded by hand. */
export const GUARANTEE_DAYS = 30 as const;
/** The founder's extras go to this many live paid checkouts started before `FOUNDING_ENDS_AT`; never raised, never freed. */
export const OFFER_PLACES = 20 as const;
/** The founder's setup call, in minutes. */
export const OFFER_CALL_MINUTES = 15 as const;
/** The founder's free booking link; empty until the owner makes one, and "Book {callMinutes} Minutes" is drawn only when it is set. */
export const OFFER_BOOKING_URL: string = "";
/** The founder checks in with a launch customer this many days after their subscription started. */
export const OFFER_CHECKIN_DAYS = [14, 30] as const;
/** The founder sends the video within a day: of the payment, and once the free page is open, of the end of setup. */
export const OFFER_VIDEO_DAYS = 1 as const;

/** A sale's last hours: the offer card's clock icon turns to the warning colour. */
export const LAST_HOURS_MS = 72 * 3_600_000;

/** A customer's own name: renewed from `windowDays` before it expires, told to us every day from `urgentDays` before, and
 *  never charged where the registry asks more than `registryCapEur` for the year. */
export const NAME_YEAR = { windowDays: 30, urgentDays: 7, registryCapEur: 40 } as const;

/** Buying a name: at most `perDay` a UTC day, and an order with no answer after `patienceMin` is told to us.
 *  One refused for a reason of ours, or whose name Vercel could not confirm, is tried again after `retryMin`.
 *  A name that could not be bought is mailed on each of `lostMailDays` after it, and with no answer all of it goes back on `allBackDays`.
 *  One whose owner is still unknown is asked about once after `ownerMailDays`, and told to us after `ownerCallDays`; each of the owner's details is at most `ownerChars` long. */
export const NAME_ORDER = { perDay: 10, patienceMin: 30, retryMin: 60, lostMailDays: [0, 5], allBackDays: 7, ownerMailDays: 2, ownerCallDays: 7, ownerChars: 100 } as const;

/** A bought name is switched off unless its owner's email address is confirmed within `days`. They are mailed on each of `mailDays`, and we are told from the last of them on. */
export const NAME_CONFIRM = { days: 15, mailDays: [3, 8, 12] } as const;

/** A homepage that is ready and not put live: its customer is reminded once after `mailDays`, and we are told once after `callDays`, to call. */
export const HOME_WAITS = { mailDays: 3, callDays: 7 } as const;

/** The endings we sell a name in, the best known first. Each renews within `NAME_YEAR.registryCapEur` and its registry asks for no field of its own
 *  (read at Vercel, 2027-01-02); `.studio`, `.store` and `.co` cost more, and Vercel sells no `.de` or `.co.uk`. */
export const NAME_ENDINGS = ["com", "net", "org", "shop", "cafe"] as const;

/** A website started before its payment: kept `keepDays`, `names` offered at once, its address mailed for its first `mails` in those days, and its checkout closes after `checkoutMin`, so no price on it goes stale. */
export const SITE_START = { keepDays: 30, names: 6, mails: 3, checkoutMin: 60 } as const;
