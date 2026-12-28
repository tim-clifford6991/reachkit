// The website field's press, on any page of ours: the free page's first step, told which page it came from.
"use server";

import { headers } from "next/headers";
import type { Asked } from "../first-page/actions";

export async function askForPage(state: Asked, form: FormData): Promise<Asked> {
  // Loaded at the press, so no page that draws the field loads the flow.
  const [{ env }, { sendWebsite }] = await Promise.all([import("@/lib/config/env"), import("../first-page/actions")]);
  // A static page can't write its own address into the form; the browser sends it, with the link's channel tag, to our own origin alone.
  const from = URL.parse((await headers()).get("referer") ?? "");
  const own = from !== null && from.origin === new URL(env.NEXT_PUBLIC_APP_URL).origin;
  form.set("from", own ? from.pathname : "");
  form.set("ref", form.get("ref") ?? ((own && from.searchParams.get("ref")) || ""));
  return sendWebsite(state, form);
}
