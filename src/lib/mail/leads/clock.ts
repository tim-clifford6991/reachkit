// BUILD §4.2 — hours and minutes as milliseconds, once. Unit conversions, not tunables: every cadence comes from `src/lib/config/constants.ts`.
const MS_PER_HOUR = 3_600_000;

export function hoursAfter(at: Date, hours: number): Date {
  return new Date(at.getTime() + hours * MS_PER_HOUR);
}
