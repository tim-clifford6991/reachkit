// The owner page's three presses. Each asks again who is signed in: an action is an address of its own, open to any request.
"use server";

import { revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { currentSession } from "@/lib/account/identity";
import { isOwner } from "@/lib/account/owner";
import { now } from "@/lib/config/now";

const PATH = "/app/test-customer";

async function ownerOnly(): Promise<void> {
  const session = await currentSession();
  if (session === null || !(await isOwner(session.userId))) notFound();
}

export async function startWalk(): Promise<void> {
  await ownerOnly();
  await (await import("@/lib/test-customer/walk")).startTestCustomer();
  revalidatePath(PATH);
}

/** `step` is the one the page showed, so a second press never runs the step after it. */
export async function goToNextStep(form: FormData): Promise<void> {
  await ownerOnly();
  const [{ nextStep }, { sendSubjectEvents }] = await Promise.all([import("@/lib/test-customer/walk"), import("@/jobs/client")]);
  await nextStep(String(form.get("step")), now(), sendSubjectEvents);
  revalidatePath(PATH);
}

/** Whether it went through. One that did not is logged and said on the card, not answered with the error screen. */
export async function deleteWalk(): Promise<boolean> {
  await ownerOnly();
  const { deleteTestCustomer } = await import("@/lib/test-customer/walk");
  const done = await deleteTestCustomer(now()).then(() => true, (error: unknown) => {
    console.error(JSON.stringify({ event: "test_customer_delete_failed", error: error instanceof Error ? error.message : String(error) }));
    return false;
  });
  revalidatePath(PATH);
  return done;
}
