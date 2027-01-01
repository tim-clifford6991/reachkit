// SPEC §7 *Strong, recent sources* — how a page says when an older source is from.
import type { Language } from "@/lib/locale/locales";

/** How the page's language writes an age date: "July 2025", or the year alone. */
export function whenSaid(ageAt: string, language: Language, month: "long" | "short" = "long"): string {
  return /^\d{4}$/.test(ageAt) ? ageAt : new Intl.DateTimeFormat(language, { month, year: "numeric", timeZone: "UTC" }).format(new Date(`${ageAt}T12:00:00Z`));
}

/** Whether a sentence states an age date's year and, where it has one, its month. */
export const saysWhen = (sentence: string, ageAt: string, language: Language, lower = sentence.toLowerCase()): boolean => lower.includes(ageAt.slice(0, 4)) && (/^\d{4}$/.test(ageAt) || (["long", "short"] as const).some((form) => lower.includes(whenSaid(ageAt, language, form).replace(/\d{4}/, "").replace(/\.$/, "").trim().toLowerCase())));
