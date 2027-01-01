// src/lib/market/questions/profile.ts — what a business's searches are chosen by (SPEC §6), made of the brief's answer.
import { PROFILE_LIST_BOUNDS } from "@/lib/config/constants";
import { isBusinessKind } from "@/lib/market/kinds";
import { profileTown } from "@/lib/market/rivals/reach";
import { isPlaceholder, withoutPlaceholders } from "@/lib/measure/placeholder";
import { REACHES, type Offering, type Profile, type Reach } from "./profile-types";

export { REACHES, type Profile };

/** The model's answer, before `normaliseProfile` reads it. */
type ProfileAnswer = Omit<Profile, "offerings" | "kind" | "reach"> & {
  offerings?: readonly Offering[];
  kind?: string;
  reach?: string;
};

/**
 * The model's answer as a `Profile`. Pure.
 *
 * - A placeholder (`<UNKNOWN>`, "n/a") is no answer, in any field: it is stored empty, which every
 *   reader already takes as none, and nothing is put in its place. An offering whose
 *   category is a placeholder is dropped.
 * - The offerings are ordered by weight, the weights made shares of 1, and
 *   two with the same category are one. Where the model's `category` is
 *   not among them it leads them, with the largest weight's share: the
 *   category is what the first seed is bought on, so the first offering
 *   is always that line.
 * - A kind or a reach the model could not place is absent.
 * - A town is kept only for a business that sells locally (`profileTown`): a national or
 *   international business, and software, are measured across their country, whatever address the
 *   footer carries.
 */
export function normaliseProfile(answer: ProfileAnswer): Profile {
  const { offerings: answered, kind, reach, ...rest } = answer;
  const category = isPlaceholder(rest.category) ? "" : rest.category;
  const offerings = normaliseOfferings(category, answered ?? []);
  const reachOf = (REACHES as readonly string[]).includes(reach ?? "") ? (reach as Reach) : undefined;
  return withoutPlaceholders({
    ...rest,
    category,
    ...(offerings.length === 0 ? {} : { offerings }),
    ...(isBusinessKind(kind) ? { kind } : {}),
    ...(reachOf === undefined ? {} : { reach: reachOf }),
    ...(rest.town === undefined ? {} : { town: profileTown({ town: rest.town, reach: reachOf, kind }) ?? "" }),
  });
}

function normaliseOfferings(category: string, answered: readonly Offering[]): Offering[] {
  const kept: Offering[] = [];
  const key = (text: string): string => text.trim().toLowerCase();
  for (const offering of [...answered].sort((x, y) => y.weight - x.weight)) {
    const name = offering.name.trim();
    const offered = offering.category.trim();
    if (offered === "" || isPlaceholder(offered)) continue;
    const held = kept.find((o) => key(o.category) === key(offered));
    if (held !== undefined) held.weight += offering.weight;
    else kept.push({ name: name === "" ? offered : name, category: offered, weight: offering.weight });
  }
  if (category !== "" && !kept.some((o) => key(o.category) === key(category))) {
    kept.unshift({ name: category, category, weight: kept[0]?.weight ?? 1 });
  } else if (category !== "") {
    const first = kept.findIndex((o) => key(o.category) === key(category));
    kept.unshift(...kept.splice(first, 1));
  }
  const total = kept.reduce((sum, o) => sum + o.weight, 0);
  return kept.slice(0, PROFILE_LIST_BOUNDS.offerings.max).map((o) => ({ ...o, weight: Number((o.weight / total).toFixed(3)) }));
}
