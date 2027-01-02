// SPEC §1 — whether a visitor may start a website alone. One stored row, set through the box's trigger, so it turns with no
// deploy; none is closed. Closed, no visitor's start goes on to payment; one we open on a call does.
import { revalidatePath } from "next/cache";

// Loaded at the call: the database client checks its environment when it loads, and a page is built without one.
const events = () => import("@/lib/ops/events");

export async function startsOpen(): Promise<boolean> {
  return (await (await events()).latestOpsEventCode("website_setup", "starts")) === "open";
}

export async function turnStarts(open: boolean): Promise<void> {
  await (await events()).writeOpsEvents("website_setup", { code: open ? "open" : "closed", read: "starts" });
  revalidatePath("/website-setup");
}
