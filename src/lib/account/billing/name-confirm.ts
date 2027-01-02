// SPEC §3 — the registrar's mail to a bought name's owner. Unconfirmed, the name is switched off and the website with it, so Vercel
// is asked every day until it is confirmed and the name resolves. Its last answer is kept on the order, which is what Overview reads.
import { NAME_CONFIRM } from "@/lib/config/constants";
import { dbAdmin } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import { nameserversOf, publicRecordOf } from "@/lib/egress";
import { reportIncident, tellOnce } from "@/lib/mail/ops/incident";
import { buildNameConfirm, buildNameHold } from "@/lib/mail/templates/account";
import { formatDate } from "@/lib/presentation/format";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { contactVerification } from "@/lib/vendors/vercel/registrar";
import { mailOnce } from "./name-owner";
import { hasEnded } from "./status";
import { billingStore } from "./store";

/** The order id of a name paid for in Stripe's test mode, which is never bought. */
export const TEST_ORDER = "test";

type Settled = { readonly done: true } | { readonly degraded: string };
const DONE: Settled = { done: true };

/** What Overview asks of the customer: the mail to confirm, or a name switched off; there `email` is `null` once it is confirmed. */
export type NameToConfirm = { readonly name: string } & ({ readonly at: "open"; readonly email: string; readonly by: Date } | { readonly at: "offline"; readonly email: string | null });

/** From the last daily answer alone. `null` with nothing to confirm, and before the first answer. */
export async function nameToConfirm(userId: string): Promise<NameToConfirm | null> {
  const { data, error } = await dbAdmin().from("name_orders").select("name, confirm_email, confirm_by, offline_at").eq("user_id", userId).eq("state", "registered").limit(1);
  if (error !== null) throw new Error(`name confirm: ${error.message}`);
  const order = data[0];
  if (order === undefined) return null;
  const { name, confirm_email: email } = order;
  if (order.offline_at !== null) return { name, at: "offline", email };
  const by = new Date(order.confirm_by ?? NaN);
  // Past its last day, only the next check can say whether it is switched off.
  return email !== null && by.getTime() > Date.now() ? { name, at: "open", email, by } : null;
}

/** The registered names whose mail is not confirmed yet, or that are still switched off. */
export async function confirmationsOpen(): Promise<readonly string[]> {
  const { data, error } = await everyRow(() => dbAdmin().from("name_orders").select("id, order_id").eq("state", "registered").or("confirmed_at.is.null,offline_at.not.is.null").order("id"));
  if (error !== null) throw new Error(`name confirm: ${error.message}`);
  return data.flatMap(({ id, order_id }) => (order_id === TEST_ORDER ? [] : [id]));
}

async function keep(id: string, change: { confirm_email?: string | null; confirm_by?: string | null; confirmed_at?: string | null; offline_at?: string | null }): Promise<void> {
  const { error } = await dbAdmin().from("name_orders").update(change).eq("id", id);
  if (error !== null) throw new Error(`name confirm: ${error.message}`);
}

/** Asks Vercel and keeps its answer. A read that fails throws and changes nothing, so it is never taken for an answer. */
export async function readConfirmation(order: { readonly id: string; readonly name: string }): Promise<Awaited<ReturnType<typeof contactVerification>>> {
  const said = await contactVerification(order.name);
  if (said === "confirmed") await keep(order.id, { confirm_email: null, confirm_by: null, confirmed_at: new Date().toISOString() });
  else if (said !== "soon") await keep(order.id, { confirm_email: said.email, confirm_by: said.by.toISOString(), confirmed_at: null });
  return said;
}

/** Whether public DNS has lost the name; `null` where it could not say. A name with nameservers is on, whatever it answers. */
async function switchedOff(name: string): Promise<boolean | null> {
  const record = await publicRecordOf(name);
  return record === null ? null : record.kind === "none" && (await nameserversOf(name)) === null;
}

const dayOf = (at: number): number => Math.floor(at / DAY_MS);

/** One name's day: its state read and kept, then at most one mail to its customer, and from the last reminder on one to us. */
export async function checkConfirmation(id: string, now: Date): Promise<Settled> {
  const { data, error } = await dbAdmin().from("name_orders").select("id, name, user_id, offline_at").eq("id", id).eq("state", "registered").limit(1);
  if (error !== null) throw new Error(`name confirm: ${error.message}`);
  const order = data[0];
  if (order === undefined) return DONE;
  const read = await billingStore().account(order.user_id!);
  if (!read.ok) return { degraded: "name-account-unread" };
  if (read.account === null || read.account.deleted_at !== null || hasEnded(read.account, now)) return DONE;

  const said = await readConfirmation(order), { name } = order, open = typeof said === "string" ? null : said;
  if (said === "soon") return DONE;
  let offline = order.offline_at !== null;
  // Vercel's answer holds no word for a name on hold: it is one past its last day that no longer resolves.
  if (offline || (open !== null && open.by <= now)) {
    const off = await switchedOff(name);
    if (off !== null && off !== offline) await keep(id, { offline_at: off ? now.toISOString() : null });
    offline = off ?? offline;
  }
  // Counted back from the registrar's own last day, which moves when the address is corrected.
  const day = open === null ? 0 : dayOf(now.getTime()) - dayOf(open.by.getTime()) + NAME_CONFIRM.days, last = NAME_CONFIRM.mailDays.at(-1)!;
  if (offline || day >= last) await tellOnce("name-order", `${name}/unconfirmed`, (event) => reportIncident({ occasion: "name-order", name, because: "unconfirmed" }, undefined, event));
  if (open === null) return DONE;
  if (offline) return mailOnce(`name-hold/${id}`, read.account.email, buildNameHold({ name, email: open.email }));
  const due = NAME_CONFIRM.mailDays.filter((each) => day >= each).at(-1);
  if (due === undefined || open.by <= now) return DONE;
  return mailOnce(`name-confirm/${id}/${due}`, read.account.email, buildNameConfirm({ name, email: open.email, date: formatDate(open.by, "UTC"), last: due === last }));
}
