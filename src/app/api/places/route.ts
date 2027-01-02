// src/app/api/places/route.ts — SPEC §6: the towns a founder picks from while typing, in setup or before they have an account. It reads the stored list and buys nothing.
import { adapter } from "../_adapter";
import { currentSession } from "@/lib/account/identity";
import { takeLimits } from "@/lib/limits";
import { isCountry } from "@/lib/locale/locales";
import { searchTowns } from "@/lib/locale/towns";
import { networkKeyOf } from "@/lib/scan/admission";

/** The field's own length. */
const TYPED_MAX = 80;

export const GET = adapter("GET /api/places", async (request: Request): Promise<Response> => {
  const session = await currentSession();
  const asked = new URL(request.url).searchParams;
  const country = asked.get("country");
  if (!isCountry(country)) return Response.json({ error: "malformed_query" }, { status: 400 });
  if (!(await takeLimits("place_search", session === null ? { network: networkKeyOf(request.headers) } : { user: session.userId }))) return Response.json({ error: "too_many" }, { status: 429 });
  return Response.json({ towns: await searchTowns(country, (asked.get("q") ?? "").slice(0, TYPED_MAX)) });
});
