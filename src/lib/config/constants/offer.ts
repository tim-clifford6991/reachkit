// src/lib/config/constants/offer.ts — the launch offer: when the sale ends, its price, the money back, the founder places. Imports nothing.

/** The first instant after the Founding 20 Launch (`PRICE_EUR_CENTS`); a checkout started from it is sold the list price. Never moved. */
export const FOUNDING_ENDS_AT = "2027-01-01T00:00:00Z" as const;
/** What a new customer pays a month once the launch has ended. */
export const LIST_PRICE_EUR_CENTS = 7900 as const;
/** The Stripe coupon, 3000 cents off forever, that sells the list Price at `PRICE_EUR_CENTS` in the launch; made by hand in both modes, its name is the line Stripe's page shows. */
export const LAUNCH_COUPON_ID = "launch-offer" as const;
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
/** The founder sends the report video within a day (`marketing/first-customers/walkthrough-video.md`). */
export const OFFER_VIDEO_DAYS = 1 as const;
/** A launch customer's founder due dates, the Billing tab's and the owner's paid mail's one source. */
export const founderDates = (takenAt: Date): { video: Date; checkIns: Date[] } => ({
  video: new Date(takenAt.getTime() + OFFER_VIDEO_DAYS * 86_400_000),
  checkIns: OFFER_CHECKIN_DAYS.map((days) => new Date(takenAt.getTime() + days * 86_400_000)),
});
