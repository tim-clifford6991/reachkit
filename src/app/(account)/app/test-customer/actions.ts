// The owner page's four presses. Each asks again who is signed in: an action is an address of its own, open to any request.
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

/** Whether the press went through. One that did not is logged and said on the card, not answered with the error screen. */
async function pressed(name: string, press: () => Promise<unknown>): Promise<boolean> {
  const done = await press().then(() => true, (error: unknown) => {
    console.error(JSON.stringify({ event: "test_customer_press_failed", name, error: error instanceof Error ? error.message : String(error) }));
    return false;
  });
  revalidatePath(PATH);
  return done;
}

export async function startWalk(): Promise<void> {
  await ownerOnly();
  const { startTestCustomer } = await import("@/lib/test-customer/walk");
  const made = await startTestCustomer();
  if (made !== null) {
    const { startPipeline } = await import("@/app/api/_start-pipeline");
    startPipeline(made.scanId, Date.now(), async () => (await import("@/lib/scan/run")).runScan({ ...made, tier: "free" }));
  }
  revalidatePath(PATH);
}

/** `step` is the one the page showed, so a second press never runs the step after it. */
export async function goToNextStep(form: FormData): Promise<void> {
  await ownerOnly();
  const [{ nextStep }, { sendSubjectEvents }] = await Promise.all([import("@/lib/test-customer/walk"), import("@/jobs/client")]);
  await nextStep(String(form.get("step")), now(), sendSubjectEvents);
  revalidatePath(PATH);
}

/** Takes nothing from the page: the server finds the test customer, and only this press opens a checkout in test mode. */
export async function openTestCheckout(): Promise<boolean> {
  await ownerOnly();
  return pressed("pay", async () => (await import("@/lib/test-customer/walk")).openPayment(now()));
}

export async function deleteWalk(): Promise<boolean> {
  await ownerOnly();
  return pressed("delete", async () => (await import("@/lib/test-customer/walk")).deleteTestCustomer(now()));
}
