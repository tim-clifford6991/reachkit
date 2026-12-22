// BUILD §4.7 — Notifications: one switch per stoppable mail.
//
// The rows are projected from `MAIL_KINDS`' `stoppable: 'toggle'` subset
// (`notificationRows`), so a fourth stoppable mail arrives as a fourth
// switch. They never touch address-wide suppression (ADR-042), and the card
// closes by naming the mail that cannot be switched off.
//
// Each switch goes to `setNotifyPref` through `../panel-actions.ts` and
// answers in words. Which kinds may be stopped is asked again on the server:
// the sign-in mail is not a customer's to switch off.
"use client";

import type React from "react";
import { useOptimistic } from "react";
import { Info } from "lucide-react";
import { fill } from "@/lib/presentation/copy/fill";
import { WEEK_PLAN } from "@/lib/config/constants";
import { setNotificationAction } from "../panel-actions";
import { NOTIFY_KIND_FIELD, NOTIFY_ON_FIELD, OFF, ON } from "../panel-state";
import { vetoWindowLabel } from "./PublishingPanel";
import { useSetting } from "./useSetting";
import { useWritable } from "../../_shell/writable";
import { CARD, CARD_BODY, CARD_LEAD, CARD_TITLE } from "../frame";
import type { NotificationRow } from "../notifications";
import { Linked } from "../Linked";
import { CALENDAR_HREF } from "../../_overview/week";
import type { SettingsModel } from "../model";
import type { NotificationsWords } from "../words";

const INK = "text-base-content/70";

/** What a row says under its name. */
function RowLine(p: { row: NotificationRow; vetoHours: number; words: NotificationsWords }): React.JSX.Element | null {
  const w = p.words;
  if (p.row.kind === "weekly") {
    return <p className={`text-sm wrap-anywhere ${INK}`}>{fill(w["settings.notifications.weekly.note"], { days: String(WEEK_PLAN.days) })}</p>;
  }
  if (p.row.kind !== "draft-ready") return null;
  if (!p.row.on) {
    return (
      <p className={`flex min-w-0 items-start gap-2 text-sm ${INK}`} data-testid="notification-draft-ready-off">
        <Info size={16} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0 text-primary" />
        <span className="min-w-0 wrap-anywhere">
          <Linked sentence={w["settings.notifications.draft-ready.off"]} word={w["shell.nav.week"]} href={CALENDAR_HREF} />
        </span>
      </p>
    );
  }
  return <p className={`text-sm wrap-anywhere ${INK}`}>{fill(w["settings.notifications.draft-ready.note"], { window: vetoWindowLabel(p.vetoHours, w) })}</p>;
}

export function NotificationsPanel(p: { settings: SettingsModel; words: NotificationsWords }): React.JSX.Element {
  const w = p.words;
  const writer = useSetting(w);
  // Where nothing may be written only the rows that are on are drawn, without a switch, and no address is named.
  const writable = useWritable();
  /** The switches as this render believes them, which during a write is the
   *  state the write asks for; without it a switch snaps back when pressed. */
  const [rows, expect] = useOptimistic(p.settings.notifications);

  function toggle(kind: string, on: boolean): void {
    const form = new FormData();
    form.set(NOTIFY_KIND_FIELD, kind);
    form.set(NOTIFY_ON_FIELD, on ? ON : OFF);
    writer.press(setNotificationAction, form, () =>
      expect(rows.map((row) => (row.kind === kind ? { ...row, on } : row)))
    );
  }

  // Split around the address so it alone is mono.
  const [sentTo = "", afterTo = ""] = fill(w["settings.notifications.to"], { email: "\u0000" }).split("\u0000");

  return (
    <section className={CARD}>
      <div className={CARD_BODY}>
        <div className="flex min-w-0 flex-col">
          <h2 className={CARD_TITLE}>{w["settings.notifications.title"]}</h2>
          {writable ? (
            <p className={CARD_LEAD} data-testid="notifications-to">
              {sentTo}
              <span className="font-mono break-all">{p.settings.account.email}</span>
              {afterTo}
            </p>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-col" data-testid="setting-notifications">
          {rows.filter((row) => writable || row.on).map((row) => (
            <div
              key={row.kind}
              className="border-base-300 flex min-w-0 items-start justify-between gap-3 border-t py-2 first:border-t-0"
              data-testid={`notification-${row.kind}`}
            >
              <div className="flex min-w-0 flex-col gap-1">
                <label htmlFor={`notify-${row.kind}`} className="text-sm font-semibold wrap-anywhere">{w[row.copyKey]}</label>
                <RowLine row={row} vetoHours={p.settings.publishing.vetoHours} words={w} />
              </div>
              {writable ? <label className="flex min-h-11 shrink-0 cursor-pointer items-start lg:-mt-0.5 lg:min-h-8">
                <input
                  id={`notify-${row.kind}`}
                  type="checkbox"
                  role="switch"
                  className="toggle toggle-primary"
                  checked={row.on}
                  disabled={writer.busy}
                  onChange={(e) => toggle(row.kind, e.target.checked)}
                />
              </label> : null}
            </div>
          ))}
        </div>

        {rows.some((row) => row.on) ? null : (
          <p className={`text-sm wrap-anywhere ${INK}`} data-testid="notifications-none">
            {w["settings.notifications.none"]}
          </p>
        )}
        <p className={`border-base-300 border-t pt-2 text-sm wrap-anywhere ${INK}`} data-testid="notifications-always-on">
          {w["settings.notifications.always-on"]}
        </p>
      </div>
    </section>
  );
}
