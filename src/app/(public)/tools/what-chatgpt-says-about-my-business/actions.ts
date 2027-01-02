// The one press of the ChatGPT tool. It is posted, so nothing typed is ever in an address.
"use server";

import { headers } from "next/headers";
import { copy } from "@/lib/presentation/copy";
import { checkedDomain } from "../../_library/parts";
import { countUse } from "../_check/count";
import { nameOf, saidOf } from "../_check/says";
import { toolOf } from "../_check/tools";
import { wordsOf } from "./words";
import type { Asked } from "./ask-leaf";

const TOOL = toolOf("what-chatgpt-says-about-my-business");
const REFUSED = { limit: TOOL.field.problem.limit, full: "tools.says.full", failed: "tools.says.failed" } as const;

export async function askChatGptAboutMe(_: Asked, form: FormData): Promise<Asked> {
  const field = (name: string): string => {
    const value = form.get(name);
    return typeof value === "string" ? value.slice(0, 300) : "";
  };
  const typed = { business: field("business"), town: field("town"), website: field("website") };
  const business = nameOf(typed.business), town = nameOf(typed.town), site = checkedDomain(typed.website);
  if (business === null) return { typed, wrong: { field: "business", line: copy("tools.says.business.wrong") } };
  if (town === null) return { typed, wrong: { field: "town", line: copy("tools.says.town.wrong") } };
  if (site === undefined && typed.website.trim() !== "") return { typed, wrong: { field: "website", line: copy(TOOL.field.problem.address) } };
  const requestHeaders = await headers();
  const said = await saidOf({ business, town, ...(site === undefined ? {} : { website: site }) }, requestHeaders);
  if (typeof said === "string") return { typed, site, refused: copy(REFUSED[said]) };
  countUse(TOOL.tag, requestHeaders);
  return { typed, site, answer: wordsOf(said) };
}
