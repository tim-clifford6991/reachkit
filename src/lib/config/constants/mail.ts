// src/lib/config/constants/mail.ts — the mail sequences and when they are sent. Imports nothing.

export const NURTURE_H = Object.freeze([24, 72, 168] as const);
/** An unpaid checkout is answered on the first hourly tick this long after it was opened. */
export const CHECKOUT_MAIL_AFTER_H = 1 as const;

// The weekly clock
export const WEEK_START = "monday" as const;                 // not a tunable, pinned so it is stated once
export const WEEKLY_DUE_HOUR_LOCAL = 6 as const;              // site-local, never UTC

// Account lifecycle
export const SETUP_REMINDER_OFFSETS_H = Object.freeze([24, 72, 168] as const);
// SPEC §8 Retention: win-back once at +30 d after access ends.
export const RETENTION_MAIL = Object.freeze({
  winbackAfterAccessDays: 30,
} as const);
export const NURTURE_MAX_TOUCHES = 3 as const;
/** After those, someone with a free first page hears at most once in this many days. */
export const FREE_PAGE_MAIL_EVERY_DAYS = 7 as const;
export const SEQUENCE_START_DEADLINE_DAYS = 7 as const;
export const FIRST_PAGE_RETRY_WINDOW_H = 24 as const;
export const FIRST_PAGE_RETRY_MINUTES = Object.freeze([5, 30, 120, 360, 720, 1440] as const);
/** A writer's claim on a report's free page older than this never finished (its
 *  invocation died): the next lead may take the scan and write it. Longer than
 *  any one job invocation can live. SPEC §2. */
export const FIRST_PAGE_CLAIM_STALE_MINUTES = 30 as const;

/** SPEC §8: the page-ready mail carries the page's first paragraphs and no
 *  more, because the mail is where a reader decides to open the page, and a
 *  whole draft in an inbox is a page nobody then reads. Three: the
 *  answer-first opening and the two blocks that say whether the page keeps
 *  its promise. */
export const MAIL_PAGE_LINES = 3 as const;

/** How long a failing mail is tried from its first try before it stops and the owner is told, so two days without mail lose nothing. */
export const MAIL_TRY_DAYS = 3 as const;

/** A failing mail's tries on every tick before it is tried once an hour: an hour of quarter-hour ticks. */
export const MAIL_EAGER_TRIES = 4 as const;

/** The longest the connected mail waits for the page-ready mail to bring its news, in hours. */
export const MAIL_JOIN_H = 2 as const;

/** The digest's hour: the owner reads one mail a day, after the night's work. */
export const DIGEST_HOUR_UTC = 7;

/** The weekly mail's "can take months" line stops here: after two months it reads as a reason to leave, not a promise. */
export const MAIL_PACE_WEEKS = 8;
