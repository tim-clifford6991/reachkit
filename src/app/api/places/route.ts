// src/app/api/places/route.ts — SPEC §6: the towns a founder picks from while typing. For a signed-in account only; it reads the stored list and buys nothing.
import { adapter } from "../_adapter";
import { currentSession } from "@/lib/account/identity";
import { takeLimits } from "@/lib/limits";
import { isCountry } from "@/lib/locale/locales";
import { searchTowns } from "@/lib/locale/towns";

/** The field's own length. */
const TYPED_MAX = 80;

export const GET = adapter("GET /api/places", async (request: Request): Promise<Response> => {
  const session = await currentSession();
  if (session === null) return Response.json({ error: "unauthenticated" }, { status: 401 });
  const asked = new URL(request.url).searchParams;
  const country = asked.get("country");
  if (!isCountry(country)) return Response.json({ error: "malformed_query" }, { status: 400 });
  if (!(await takeLimits("place_search", { user: session.userId }))) return Response.json({ error: "too_many" }, { status: 429 });
  return Response.json({ towns: await searchTowns(country, (asked.get("q") ?? "").slice(0, TYPED_MAX)) });
});
