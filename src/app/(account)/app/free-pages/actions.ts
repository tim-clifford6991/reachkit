// The two presses of the owner's free pages. Each asks again who is signed in: an action is an address of its own, open to any request.
"use server";

import { revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { currentSession } from "@/lib/account/identity";
import { isOwner } from "@/lib/account/owner";
import { now } from "@/lib/config/now";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { isChannel } from "./channels";

/** What a form says after a press that led nowhere, and the website typed or the question picked, still in the form. */
export interface Said {
  readonly problem?: string;
  readonly typed?: string;
}

async function ownerOnly(): Promise<void> {
  const session = await currentSession();
  if (session === null || !(await isOwner(session.userId))) notFound();
}

const PROBLEM = {
  empty: "landing.problem.empty",
  not_a_hostname: "landing.problem.not-a-hostname",
  ip_literal: "landing.problem.ip-literal",
  no_public_suffix: "landing.problem.no-public-suffix",
  too_long: "landing.problem.too-long",
  not_found: "flow.site.not-found",
  limited: "flow.site.limited",
  none: "flow.owner.problem.none",
  full: "flow.owner.problem.full",
  moved: "flow.owner.problem.moved",
} as const satisfies Record<string, CopyKey>;

async function ask(visitId: string, question: string | null): Promise<Said> {
  const run = await (await import("@/lib/free-page/owners")).askOwnersPage(visitId, question, now());
  // The time makes each press a run of its own: the queue drops one it has had.
  if (run === "question" || run === "page") await (await import("@/jobs/lead-first-page")).sendFirstPage(visitId, `${run}/${now().getTime()}`);
  revalidatePath("/app/free-pages");
  return run === "none" || run === "full" || run === "moved" ? { problem: copy(PROBLEM[run]) } : {};
}

export async function makePage(_: Said, form: FormData): Promise<Said> {
  await ownerOnly();
  const typed = String(form.get("website") ?? "").slice(0, 300), channel = form.get("channel");
  if (!isChannel(channel)) return { problem: copy("flow.owner.problem.channel"), typed };
  const [{ enterWebsite }, { OWNERS }] = await Promise.all([import("@/lib/free-page/visit"), import("@/lib/free-page/store")]);
  const answer = await enterWebsite({ typed, network: null, ref: channel, cameFrom: OWNERS });
  return answer.kind === "refused" ? { problem: copy(PROBLEM[answer.because]), typed } : ask(answer.visitId, null);
}

/** The question picked, or none where a run that stopped is asked for again. */
export async function goOn(visitId: string, _: Said, form: FormData): Promise<Said> {
  await ownerOnly();
  const question = form.get("question");
  return typeof question === "string" ? { ...(await ask(visitId, question)), typed: question } : ask(visitId, null);
}
