// SPEC §4 *Pages tab*, plate F2: the Publishing switch, the next page's three moments, and four
// lines whose *Change* opens a dialog. Autopilot is the only mode, so there is no mode control;
// every write is `../panel-actions.ts`'s, and its refusal is what the customer is told. Health is a
// state, not an error.
"use client";

import type React from "react";
import { useOptimistic, useState } from "react";
import { Check, Clock4, Globe, Minus, PenLine, Plus } from "lucide-react";
import { fill } from "@/lib/presentation/copy/fill";
import { VETO } from "@/lib/config/constants";
import { isBareName } from "@/lib/market/homepage";
import { addressSecuring, asksForPress, recordAdded } from "@/lib/publish/destinations/view";
import { vetoHoursFromDays } from "@/lib/publish/settings/veto";
import { CheckConnection } from "../../../_destination/CheckConnection";
import { CnameRecord, SendSteps } from "../../../_destination/CnameRecord";
import { SettingLine } from "./SettingRow";
import { useSetting } from "./useSetting";
import { useWritable } from "../../_shell/writable";
import { EditDialog, fromSetting } from "../EditDialog";
import { CARD, CARD_BODY, CARD_LEAD, CARD_TITLE } from "../frame";
import { useLanding } from "../landing";
import { savePublishTimeAction, saveTimeZoneAction, saveVetoHoursAction, setPublishingAction } from "../panel-actions";
import { OFF, ON, PUBLISHING_ENABLED_FIELD, PUBLISH_TIME_FIELD, TIME_ZONE_FIELD, VETO_HOURS_FIELD } from "../panel-state";
import { formatVetoWindow, vetoIsWholeDays, vetoWindowDays, zoneLabel } from "../format";
import type { DestinationHealth, SettingsDestination, SettingsModel } from "../model";
import { NO_NEXT_PAGE, type NextPage } from "../next-page";
import { Linked } from "../Linked";
import { CALENDAR_HREF } from "../../_overview/week";
import { SHELL_LOCALE } from "../../_shell/format";
import type { PublishingWords, VetoWords } from "../words";

/** The window as a written line. A stored window that is not whole days renders as the hours it is, never "1.5 days". */
export function vetoWindowLabel(hours: number, w: VetoWords): string {
  if (!vetoIsWholeDays(hours)) return formatVetoWindow(hours);
  const days = vetoWindowDays(hours);
  return fill(w[days === 1 ? "settings.publishing.veto.one-day" : "settings.publishing.veto.days"], { days: String(days) });
}

const HEALTH_BADGE: Record<DestinationHealth, string> = {
  ok: "badge badge-success badge-soft badge-sm",
  expired: "badge badge-warning badge-soft badge-sm",
  error: "badge badge-error badge-soft badge-sm",
};

/** Every hour of the day, and the stored time where it is not on the hour. */
function publishTimes(current: string): readonly string[] {
  const hours = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`);
  return hours.includes(current) ? hours : [...hours, current].sort();
}

/** "16:00" as the boards write it, "4:00 PM"; a value that is not a clock time is shown as stored. */
function clockLabel(time: string): string {
  const [h, m] = time.split(":").map(Number);
  if (h === undefined || m === undefined || Number.isNaN(h) || Number.isNaN(m)) return time;
  return new Intl.DateTimeFormat(SHELL_LOCALE, { timeZone: "UTC", hour: "numeric", minute: "2-digit" }).format(Date.UTC(2026, 0, 1, h, m));
}

const NOTE = "text-sm text-base-content/70 wrap-anywhere";
const CHECK_PRESS = "btn btn-soft btn-primary min-h-11 self-start";

/** The runtime's own zones, read only once the dialog opens: four hundred options belong in the page only then. */
function ZoneSelect(p: { current: string; words: PublishingWords }): React.JSX.Element {
  const w = p.words;
  const offered = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  const zones = offered.includes(p.current) ? offered : [p.current, ...offered];
  return (
    <select className="select num w-full min-w-0" name={TIME_ZONE_FIELD} aria-label={w["settings.publishing.time-zone"]} defaultValue={p.current}>
      {zones.map((zone) => (
        <option key={zone} value={zone}>
          {zoneLabel(zone)}
        </option>
      ))}
    </select>
  );
}

/** − and +, whole days within `VETO`'s bounds; the form carries the hours the writer stores. */
function WindowStepper(p: { hours: number; words: PublishingWords }): React.JSX.Element {
  const w = p.words;
  const [days, setDays] = useState(vetoWindowDays(p.hours));
  const hours = days === vetoWindowDays(p.hours) ? p.hours : vetoHoursFromDays(days);
  const press = "btn btn-outline btn-square border-base-300 text-primary size-11";
  return (
    <div className="flex items-center gap-3">
      <input type="hidden" name={VETO_HOURS_FIELD} value={hours} />
      <button type="button" className={press} aria-label={w["settings.publishing.veto.less.label"]} disabled={days <= VETO.minDays} data-testid="veto-less" onClick={() => setDays(days - 1)}>
        <Minus size={16} strokeWidth={1.75} aria-hidden />
      </button>
      <span className="text-sm font-semibold" aria-live="polite" data-testid="veto-value">
        {vetoWindowLabel(hours, w)}
      </span>
      <button type="button" className={press} aria-label={w["settings.publishing.veto.more.label"]} disabled={days >= VETO.maxDays} data-testid="veto-more" onClick={() => setDays(days + 1)}>
        <Plus size={16} strokeWidth={1.75} aria-hidden />
      </button>
    </div>
  );
}

/** Where pages go live: the address and its word, and a dialog holding the record. */
function Where(p: { destination: SettingsDestination; words: PublishingWords }): React.JSX.Element {
  const d = p.destination;
  const w = p.words;
  const label = w["settings.publishing.destinations"];
  const live = d.hostnameState === "live";
  // One badge: an address never live has not run out, and one broken now is neither "Live" nor "Not connected yet": its health and its one sentence say it.
  const broken = live && d.health !== "ok";
  // Only we are still at it, so no record is asked for.
  const securing = addressSecuring(d.hostnameState, d.reason);
  // The press's answer replaces the stored line, which could say no line is there when the answer found one.
  const answered = asksForPress(d.hostnameState, d.reason) || (!live && d.reason === "dns_unset");
  return (
    <SettingLine
      label={label}
      // The badges share the value's column and wrap below the address, so it keeps the row's width.
      value={{
        kind: "node",
        text: (
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className={d.hostname === null ? "" : "font-mono break-all"}>{d.hostname ?? w["settings.destination.hosted"]}</span>
            {broken || (!live && d.hostname !== null && isBareName(d.hostname)) ? null : (
              <span className={live ? "badge badge-success badge-soft badge-sm" : "badge badge-warning badge-soft badge-sm"}>
                {live ? <Check size={14} strokeWidth={1.75} aria-hidden /> : null}
                {w[live ? "settings.destination.hostname.live" : "settings.destination.hostname.waiting"]}
              </span>
            )}
            {broken ? <span className={HEALTH_BADGE[d.health]}>{w[d.copy.state]}</span> : null}
          </span>
        ),
      }}
      testId={`destination-${d.id}`}
      action={d.hostname !== null && isBareName(d.hostname) ? null : (
        <EditDialog label={label} lead={w["settings.publishing.where.same"]} testId="setting-destinations" words={w}>
          <div className="group/connect flex min-w-0 flex-col gap-4">
          {d.copy.line === null ? null : <p className={`${NOTE} ${answered ? "group-has-[[data-answered]]/connect:hidden" : ""}`}>{fill(w[d.copy.line], { host: d.hostname ?? "" })}</p>}
          {d.dns === null ? null : (
            <>
              {securing ? null : <CnameRecord record={d.dns} added={recordAdded(d.hostnameState, d.reason)} {...(live ? { state: broken ? null : ("live" as const) } : {})} words={w} />}
              {securing || (live && !broken) ? null : <SendSteps host={d.dns.name} again={live} words={w} />}
              {/* The destination names its own host: nothing is sent. */}
              <CheckConnection pressClass={CHECK_PRESS} words={w} />
            </>
          )}
          </div>
        </EditDialog>
      )}
    />
  );
}

/** One moment of the next page, on the daisyUI vertical timeline. */
function Moment(p: { icon: React.ReactNode; title: string; first?: boolean; last?: boolean; children: React.ReactNode }): React.JSX.Element {
  return (
    <li>
      {p.first === true ? null : <hr className="bg-base-300" />}
      <div className="timeline-middle text-primary">{p.icon}</div>
      <div className="timeline-end flex min-w-0 flex-col py-1 text-sm">
        <span className="font-semibold wrap-anywhere">{p.title}</span>
        {p.children}
      </div>
      {p.last === true ? null : <hr className="bg-base-300" />}
    </li>
  );
}

export function PublishingPanel(p: { settings: SettingsModel; next?: NextPage; words: PublishingWords }): React.JSX.Element {
  const w = p.words;
  useLanding();
  const next = p.next ?? NO_NEXT_PAGE;
  const { publishing, destinations } = p.settings;
  const writer = useSetting(w);
  // Where nothing may be written the switch is not drawn: the lead states the setting.
  const writable = useWritable();
  /** Without an optimistic arm the switch snaps back the instant it is pressed; a refused write drops it. */
  const [enabled, expectEnabled] = useOptimistic(publishing.enabled);
  const stop = vetoWindowLabel(publishing.vetoHours, w);
  const time = clockLabel(publishing.publishTime);

  function toggle(on: boolean): void {
    const form = new FormData();
    form.set(PUBLISHING_ENABLED_FIELD, on ? ON : OFF);
    writer.press(setPublishingAction, form, () => expectEnabled(on));
  }

  const icon = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;
  return (
    <section className={CARD} data-testid="publishing-flow">
      <div className={CARD_BODY}>
        <div className="flex min-w-0 items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col">
            <h2 className={CARD_TITLE}>{w["settings.publishing.title"]}</h2>
            <p className={CARD_LEAD} data-testid="publishing-lead">
              {w[writer.busy ? "settings.publishing.saving" : enabled ? "settings.publishing.on.lead" : "settings.publishing.off.lead"]}
            </p>
          </div>
          {writable ? <label className="flex min-h-11 shrink-0 cursor-pointer items-start pt-1 lg:min-h-8" data-testid="setting-publishing_enabled">
            <input
              type="checkbox"
              role="switch"
              className="toggle toggle-primary"
              aria-label={w["settings.publishing.title"]}
              checked={enabled}
              disabled={writer.busy}
              data-testid="publishing-enabled"
              onChange={(e) => toggle(e.target.checked)}
            />
          </label> : null}
        </div>

        {!enabled ? null : next.live === null ? (
          <p className={NOTE} data-testid="publishing-timeline">
            {fill(w["settings.publishing.flow.none"], { window: stop, time })}
          </p>
        ) : (
          <ul className="timeline timeline-vertical timeline-compact timeline-snap-icon min-w-0 [&>li]:[--timeline-col-start:0]" aria-label={w["settings.publishing.flow.title"]} data-testid="publishing-timeline">
            <Moment icon={<PenLine {...icon} />} title={w["settings.publishing.flow.written"]} first>
              <span className="num text-base-content/70">{next.written}</span>
            </Moment>
            {next.first ? null : (
              <Moment icon={<Clock4 {...icon} />} title={fill(w["settings.publishing.flow.window"], { window: stop })}>
                <span className="text-base-content/70 wrap-anywhere">
                  <Linked sentence={w["settings.publishing.flow.window.note"]} word={w["shell.nav.week"]} href={CALENDAR_HREF} />
                </span>
              </Moment>
            )}
            <Moment icon={<Globe {...icon} />} title={w["settings.publishing.flow.live"]} last>
              <span className="num text-base-content/70">{next.live}</span>
            </Moment>
          </ul>
        )}

        <div className="flex min-w-0 flex-col">
          {destinations.map((destination) => (
            <Where key={destination.id} destination={destination} words={w} />
          ))}
          <SettingLine
            label={w["settings.publishing.publish-time"]}
            value={{ kind: "text", text: time, full: time }}
            testId="setting-publish_time"
            action={
              <EditDialog
                label={w["settings.publishing.publish-time"]}
                lead={w["settings.publishing.time.note"]}
                testId="setting-publish_time-dialog"
                save={async (form) => fromSetting(await savePublishTimeAction(form), w)}
                words={w}
              >
                <select className="select w-full min-w-0" name={PUBLISH_TIME_FIELD} aria-label={w["settings.publishing.publish-time"]} defaultValue={publishing.publishTime} data-testid="publish-time">
                  {publishTimes(publishing.publishTime).map((each) => (
                    <option key={each} value={each}>
                      {clockLabel(each)}
                    </option>
                  ))}
                </select>
              </EditDialog>
            }
          />
          <SettingLine
            label={w["settings.publishing.veto"]}
            value={{ kind: "text", text: stop, full: stop }}
            testId="setting-veto_hours"
            action={
              <EditDialog
                label={w["settings.publishing.veto"]}
                lead={w["settings.publishing.veto.note"]}
                testId="setting-veto_hours-dialog"
                save={async (form) => fromSetting(await saveVetoHoursAction(form), w)}
                words={w}
              >
                <WindowStepper hours={publishing.vetoHours} words={w} />
              </EditDialog>
            }
          />
          <SettingLine
            label={w["settings.publishing.time-zone"]}
            value={{ kind: "address", text: publishing.timeZone }}
            testId="setting-time_zone"
            action={
              <EditDialog
                label={w["settings.publishing.time-zone"]}
                testId="setting-time_zone-dialog"
                save={async (form) => fromSetting(await saveTimeZoneAction(form), w)}
                words={w}
              >
                <ZoneSelect current={publishing.timeZone} words={w} />
              </EditDialog>
            }
          />
        </div>
      </div>
    </section>
  );
}
