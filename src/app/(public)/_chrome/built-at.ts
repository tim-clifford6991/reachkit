import { cacheLife } from "next/cache";
import { now } from "@/lib/config/now";

/** The instant a public page states its price and phase at, kept with the page: a prerendered page says what held at its build. */
export async function builtAt(): Promise<Date> {
  "use cache";
  cacheLife("max");
  return now();
}
