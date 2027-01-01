import { REFRESH_MIN_AGE_DAYS } from "@/lib/config/constants";
import { DAY_MS } from "@/lib/scan/weekly/week";

/** §6's floor, the one comparison against `REFRESH_MIN_AGE_DAYS`: a page exactly that old is past it. */
export const pastRefreshFloor = (publishedAt: Date, at: Date): boolean => at.getTime() - publishedAt.getTime() >= REFRESH_MIN_AGE_DAYS * DAY_MS;
