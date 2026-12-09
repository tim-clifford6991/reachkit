// BUILD §4.7 — Billing, plate F3: the state, the plan and the customer's own price (read from Stripe), the launch
// lines, the day access runs to, and one control to the one Stripe destination. No refund date is shown (SPEC);
// `paid_through` arrives written, in the customer's own zone.
"use client";

import type React from "react";
import { useEffect, useRef } from "react";
import { say } from "@/app/_toast/say";
import { RESTARTED_QUERY_KEY } from "@/lib/account/identity/addresses";
import { Check } from "lucide-react";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { writtenLine } from "../../_shell/written";
import { useAction } from "./useAction";
import { SettingLine } from "./SettingRow";
import type { BillingSummary } from "../billing";
import { CARD, CARD_BODY, CARD_FOOT, CARD_LEAD, CARD_TITLE, TARGET } from "../frame";
import { GUARANTEE_DAYS, OFFER_PLACES, WEEK_PLAN } from "@/lib/config/constants";
import { priceAt } from "@/lib/account/offer/launch";

/** REQ-097 c6's three statements, one key each, so the owner can write each one. */
const BILLING_UNREADABLE_KEYS: readonly CopyKey[] = [
  "settings.billing.unreachable",
  "settings.billing.try-again",
  "settings.billing.reach-a-person",
];

export function BillingPanel(p: { billing: BillingSummary; restarted?: boolean }): React.JSX.Element {
  const { billing } = p;
  const action = useAction();
  const told = useRef(false);
  // Back from a paid restart: said once, and the marker leaves the address so a reload says nothing.
  useEffect(() => {
    if (p.restarted !== true || told.current) return;
    told.current = true;
    if (billing.readable && billing.state === "active") say(copy("settings.billing.resumed"), "ok");
    const url = new URL(window.location.href);
    url.searchParams.delete(RESTARTED_QUERY_KEY);
    window.history.replaceState(window.history.state, "", url);
  }, [p.restarted, billing]);
  const ended = billing.readable && billing.state === "ended";
  const cancelled = billing.readable && billing.state === "cancelled";
  const failed = billing.readable && !ended && billing.paymentFailed === true;
  const planLine = !billing.readable ? null : ended ? writtenLine("settings.billing.ended.line", { weekPages: WEEK_PLAN.days }) : writtenLine("settings.billing.billed");
  const gone = billing.readable && ended ? billing.pagesOffline : null;
  const offline = gone === null ? null : writtenLine(gone.past ? "settings.billing.ended.pages.past" : "settings.billing.ended.pages", { date: gone.on });
  // A price that could not be read is left out, never guessed.
  const amount = billing.readable ? billing.price : null;
  const price = [copy("plan.single", { weekPages: String(WEEK_PLAN.days) }), ...(amount === null ? [] : [`${amount} ${copy("price.interval")}`])].join(" · ");
  // Active only where the status was read and is paid: an unread status makes no claim.
  const badge = !billing.readable ? null : billing.state !== "active" ? billing.state : billing.paymentFailed === false ? "active" : null;
  const since = billing.readable ? billing.customerSince : null;
  const checkIn = billing.readable ? billing.nextCheckIn : null;
  const busy = (key: "invoices" | "resume"): React.ReactNode =>
    action.pending === key ? <span className="loading loading-spinner loading-xs" aria-hidden /> : null;

  const spot = (
    <>
      <span className="badge badge-ghost badge-sm h-auto min-h-5 wrap-anywhere" data-testid="billing-spot">
        {billing.readable && billing.place !== null ? copy("offer.billing.place", { place: String(billing.place), places: String(OFFER_PLACES) }) : copy("offer.billing.spot")}
      </span>
      <span className="text-sm wrap-anywhere">
        {/* `customerSince` is set only on the launch Price, so a cancelled standing subscriber is told no launch price to lose. */}
        {cancelled && billing.readable ? (billing.customerSince === null ? null : copy("offer.billing.ends", { price: amount ?? "", date: billing.accessUntil })) : ended ? null : copy("offer.billing.lock", { price: amount ?? "" })}
        {billing.readable && billing.late && !cancelled && !ended ? ` ${copy("offer.setup.late", { price: amount ?? "", guaranteeDays: String(GUARANTEE_DAYS) })}` : null}
      </span>
    </>
  );
  // The card's one solid primary, unless a failed payment's Pay or Start Again holds it.
  const manage = (
    <button type="button" className={`btn ${failed || ended ? "btn-soft" : "btn-primary"} ${TARGET}`} onClick={() => action.run("invoices")} disabled={action.pending !== null}>
      {busy("invoices")}
      {copy("settings.billing.manage")}
    </button>
  );

  return (
    <section className={CARD}>
      <div className={CARD_BODY}>
        <h2 className={CARD_TITLE}>{copy("settings.billing.title")}</h2>

        {failed ? (
          <div className="alert alert-warning alert-soft flex min-w-0 flex-wrap py-2" data-testid="billing-payment-failed">
            <p className="min-w-0 grow text-sm wrap-anywhere">{copy("settings.billing.payment-failed")}</p>
            <button type="button" className={`btn btn-primary ${TARGET}`} onClick={() => action.run("invoices")} disabled={action.pending !== null}>
              {copy("settings.billing.pay")}
            </button>
          </div>
        ) : null}

        <div className="flex min-w-0 flex-col">
          {badge === null ? null : (
            <SettingLine
              label={copy("settings.billing.status")}
              testId="billing-row-status"
              value={{
                kind: "node",
                text: (
                  <span className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className={badge === "active" ? "badge badge-success badge-soft badge-sm" : "badge badge-ghost badge-sm"} data-testid="billing-state">
                      {badge === "active" ? <Check size={14} strokeWidth={1.75} aria-hidden /> : null}
                      {copy(`settings.billing.${badge}`)}
                    </span>
                    {since === null ? null : spot}
                  </span>
                ),
              }}
            />
          )}
          <SettingLine label={copy("settings.billing.plan")} testId="billing-row-plan" value={{ kind: "text", text: price, full: price }} />
          <div className={`${CARD_LEAD} flex min-w-0 flex-col pb-1`}>
            {planLine === null ? null : <p data-testid={ended ? "billing-ended" : "billing-billed"}>{planLine}</p>}
            {offline === null ? null : <p data-testid="billing-offline">{offline}</p>}
            {ended ? null : <p data-testid="billing-route">{copy("settings.billing.route", { control: copy("settings.billing.manage") })}</p>}
          </div>
          {since === null ? null : (
            <SettingLine
              label={copy("offer.billing.since")}
              testId="billing-row-since"
              value={{ kind: "node", text: <span className="flex min-w-0 flex-wrap items-center gap-2"><span className="num num-phrase">{since}</span>{badge === null ? spot : null}</span> }}
            />
          )}
          {checkIn === null ? null : (
            <SettingLine
              label={copy("offer.billing.checkin")}
              testId="billing-row-checkin"
              value={{
                kind: "node",
                text: (
                  <span className="flex min-w-0 flex-wrap items-center gap-x-3">
                    <span className="num num-phrase">{checkIn}</span>
                    <a className="link link-primary" href={`mailto:${copy("chrome.footer.contact.address")}`} data-testid="billing-founder">
                      {copy("offer.founder")}
                    </a>
                  </span>
                ),
              }}
            />
          )}
          {/* The date only: `paid_through`, the day the next invoice falls or, once cancelled, the day access ends. */}
          {!billing.readable || ended ? null : (
            <SettingLine
              label={copy(cancelled ? "settings.billing.access-until" : "settings.billing.next-invoice")}
              testId="billing-row-next-invoice"
              value={{ kind: "node", text: <span className="num num-phrase" data-testid="billing-next-invoice">{billing.accessUntil}</span> }}
            />
          )}
        </div>

        {/* One control to one destination: card, invoices and cancel all live behind it; resume is its own. */}
        <div className={CARD_FOOT}>
          <p className={`${CARD_LEAD} min-w-0`} data-testid="billing-manage-note">
            {copy("settings.billing.manage.note")}
          </p>
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            {ended ? (
              <>
                <span className="flex min-w-0" data-testid="action-start">
                  {/* The day's price at render; Stripe shows the price at the press before anything is paid. */}
                  <button type="button" className={`btn btn-primary ${TARGET}`} onClick={() => action.run("resume")} disabled={action.pending !== null}>
                    {busy("resume")}
                    {copy("settings.billing.start", { price: priceAt(new Date()) })}
                  </button>
                </span>
                <span className="flex min-w-0" data-testid="action-invoices">{manage}</span>
              </>
            ) : cancelled ? (
              <>
                <span className="flex min-w-0" data-testid="action-resume">
                  <button type="button" className={`btn btn-soft btn-primary ${TARGET}`} onClick={() => action.run("resume")} disabled={action.pending !== null}>
                    {busy("resume")}
                    {copy("settings.billing.resume")}
                  </button>
                </span>
                <span className="flex min-w-0" data-testid="action-invoices">{manage}</span>
              </>
            ) : (
              <span className="flex min-w-0" data-testid="action-cancel">
                <span className="flex min-w-0" data-testid="action-invoices">{manage}</span>
              </span>
            )}
          </span>
        </div>

        {billing.readable ? null : (
          <div className="flex min-w-0 flex-col" data-testid="billing-unreadable">
            {BILLING_UNREADABLE_KEYS.map((key) => ({ key, line: writtenLine(key) }))
              .filter((written) => written.line !== null)
              .map((written) => (
                <p className={CARD_LEAD} key={written.key}>
                  {written.line}
                </p>
              ))}
          </div>
        )}
        {action.line === null ? null : <p className={CARD_LEAD} role="status">{action.line}</p>}
      </div>
    </section>
  );
}
