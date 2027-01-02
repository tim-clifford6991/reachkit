// SPEC §3 — a customer's answer to a name that could not be bought: another one, or everything back. The job carries out either within a quarter of an hour.
"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { now } from "@/lib/config/now";
import { takeLimits } from "@/lib/limits";
import { networkKeyOf } from "@/lib/scan/admission";
import type { NameChoice } from "@/lib/site-start";

async function userOf(): Promise<string> {
  const { currentAccount } = await import("@/lib/account/identity");
  return (await currentAccount())?.userId ?? redirect("/signin");
}

const warn = (event: string, error: unknown): void => console.warn(JSON.stringify({ event, detail: String(error) }));

/** Names they can have instead, asked of the registry on the press and never on the page's own render. */
export async function namesInsteadAction(): Promise<readonly NameChoice[] | "limit" | "unread"> {
  const userId = await userOf();
  if (!(await takeLimits("name_search", { network: networkKeyOf(await headers()) }))) return "limit";
  try {
    const [{ nameStands }, { namesInstead, paidStart }] = await Promise.all([import("@/lib/account/billing"), import("@/lib/site-start")]);
    const [stand, start] = await Promise.all([nameStands(userId), paidStart(userId)]);
    return stand?.at !== "lost" || start === null ? [] : await namesInstead({ start, lost: stand.name, most: stand.paid });
  } catch (error) {
    warn("names_instead_failed", error);
    return "unread";
  }
}

export async function takeNameAction(shown: NameChoice): Promise<"saved" | "limit" | "failed"> {
  const userId = await userOf();
  if (!(await takeLimits("name_search", { network: networkKeyOf(await headers()) }))) return "limit";
  if (typeof shown?.name !== "string" || !Number.isFinite(shown.first) || !Number.isFinite(shown.later)) return "failed";
  try {
    return (await (await import("@/lib/site-start")).takeInstead(userId, shown, now())) ? "saved" : "failed";
  } catch (error) {
    warn("name_instead_failed", error);
    return "failed";
  }
}

export async function everythingBackAction(): Promise<boolean> {
  const userId = await userOf();
  try {
    return await (await import("@/lib/account/billing")).nameAllBack(userId, now());
  } catch (error) {
    warn("name_all_back_failed", error);
    return false;
  }
}
