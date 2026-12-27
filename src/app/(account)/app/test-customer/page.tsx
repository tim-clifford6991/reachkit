// The owner's walk with one test customer, at `/app/test-customer`: start it, pay for it with a test card, move it to its next timed step, delete it.
// Owner-only and in no navigation: any other account is answered `notFound()`, as on the cost page.
import type React from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { env } from "@/lib/config/env";
import { now } from "@/lib/config/now";
import { isOwner } from "@/lib/account/owner";
import { LAUNCH_COUPON_ID } from "@/lib/config/constants";
import { LADDER_SLOTS, offerSlots } from "@/lib/account/offer/launch";
import { MAIL_KINDS, type MailKind } from "@/lib/mail/kinds";
import { copy } from "@/lib/presentation/copy";
import type { TestPayment } from "@/lib/test-customer/checkout";
import { readWalk, type TimedStep, type Waiting, type Walk } from "@/lib/test-customer/walk";
import { CopyValue } from "../../_destination/CnameRecord";
import { copyValueWords } from "../../_destination/words";
import { appAccount } from "../_session/account";
import { CARD_BODY } from "../costs/parts";
import { goToNextStep, openTestCheckout, startWalk } from "./actions";
import { DeleteDialog, KeepFresh, PressButton, PressForm } from "./Press";

export const metadata: Metadata = { title: copy("meta.app.walk.title") };

const WHEN = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC", timeZoneName: "short" });

/** The steps that wait for a date, which a press brings forward. */
const DATED: ReadonlySet<TimedStep> = new Set(["lead_mail", "setup_reminder", "publish", "live_check", "monday", "winback"]);

/** What to do in the private window before the press. */
function instruction(walk: Walk, step: TimedStep): string {
  if (step === "open_account" && walk.mails.length === 0) return copy("overview.walk.do.open_account.unasked");
  if (step === "setup_reminder" && walk.signedInAt === null) return copy("overview.walk.do.setup_reminder.unopened");
  return copy(`overview.walk.do.${step}`);
}

const SKIPPED = {
  "scan:free": "overview.walk.unstored.scan_free",
  "scan:deep": "overview.walk.unstored.scan_first",
  "scan:weekly": "overview.walk.unstored.scan_weekly",
  free_page: "overview.walk.unstored.free_page",
  topics: "overview.walk.unstored.topics",
  article: "overview.walk.unstored.article",
} as const;
/** A paid read nobody foresaw is recorded by its source's own name. */
const skipped = (code: string): string => copy(code in SKIPPED ? SKIPPED[code as keyof typeof SKIPPED] : "overview.walk.unstored.other");
const mailName = (kind: string): string => copy(kind in MAIL_KINDS ? `overview.walk.mail.${kind as MailKind}` : "overview.walk.mail.other");

/** The line in place of a next step. */
function waitingLine(walk: Walk): string {
  if (walk.waiting === "scan_failed" && walk.unstored.some((row) => row.step === "scan:free")) return copy("overview.walk.waiting.scan_unstored");
  return copy(`overview.walk.waiting.${walk.waiting as Exclude<Waiting, "payment">}`, walk.weekBegins === null ? {} : { when: WHEN.format(walk.weekBegins) });
}

function Card(p: { title: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <section className="card card-border min-w-0 bg-base-100">
      <div className={`${CARD_BODY} gap-3`}>
        <h2 className="card-title text-(length:--h3)">{p.title}</h2>
        {p.children}
      </div>
    </section>
  );
}

function Dated(p: { rows: readonly { name: string; at: Date }[] }): React.JSX.Element {
  return (
    <ul className="list min-w-0">
      {p.rows.map((row) => (
        <li key={`${row.name}-${row.at.toISOString()}`} className="list-row px-0">
          <span className="list-col-grow min-w-0 break-words">{row.name}</span>
          <span className="text-sm whitespace-nowrap text-base-content/70">{WHEN.format(row.at)}</span>
        </li>
      ))}
    </ul>
  );
}

/** An address for the private window: never a link, which would open it in the owner's own. */
function Address(p: { name: string; value: string; shown?: boolean }): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3">
      {p.shown === false ? p.name : <span className="min-w-0 break-all">{p.value}</span>}
      <CopyValue text={p.value} field={p.name} name={`${copy("setup.destination.guide.copy")}: ${p.name}`} words={copyValueWords()} />
    </div>
  );
}

function Payment({ payment, asked }: { payment: TestPayment; asked: boolean }): React.JSX.Element {
  return (
    <Card title={copy("overview.walk.pay.title")}>
      <p role="status">{copy(`overview.walk.pay.${payment.state}`, { price: LADDER_SLOTS.standingPrice, saving: offerSlots(now()).saving, coupon: LAUNCH_COUPON_ID })}</p>
      {payment.state === "ready" && !asked ? <p>{copy("overview.walk.pay.unasked")}</p> : null}
      {payment.state === "open" ? <Address name={copy("overview.walk.pay.link")} value={payment.url} shown={false} /> : null}
      {payment.state === "ready" ? (
        <PressForm action={openTestCheckout} failed={copy("overview.walk.pay.failed")} className="flex min-w-0 flex-col gap-3">
          <PressButton label={copy("overview.walk.pay.go")} />
        </PressForm>
      ) : null}
    </Card>
  );
}

function Customer({ walk }: { walk: Walk }): React.JSX.Element {
  const report = `${env.NEXT_PUBLIC_APP_URL}/scan/${walk.domain}`;
  return (
    <>
      {walk.runsUntil !== null || walk.waiting === "week" || walk.payment?.state === "open" || walk.payment?.state === "paid" ? <KeepFresh /> : null}
      {walk.payment !== null ? (
        <Payment payment={walk.payment} asked={walk.mails.length > 0} />
      ) : (
        <Card title={copy("overview.walk.next.title")}>
          {walk.next === null ? (
            <p role="status">{waitingLine(walk)}</p>
          ) : (
            <form action={goToNextStep} className="flex min-w-0 flex-col gap-3">
              <input type="hidden" name="step" value={walk.next.step} />
              <p className="font-semibold">{copy(`overview.walk.step.${walk.next.step}`)}</p>
              <p>{instruction(walk, walk.next.step)}</p>
              {DATED.has(walk.next.step) ? <p className="text-sm text-base-content/70">{copy("overview.walk.next.due", { when: WHEN.format(walk.next.dueAt) })}</p> : null}
              {walk.missing.length === 0 ? null : (
                <div className="flex min-w-0 flex-col gap-1 text-sm text-base-content/70">
                  <p>{copy("overview.walk.pay.missing")}</p>
                  <ul className="list-disc pl-5">
                    {walk.missing.map((name) => (
                      <li key={name} className="break-words">
                        {copy(`overview.walk.pay.missing.${name}`, { name })}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <PressButton label={copy("overview.walk.next.go")} />
            </form>
          )}
        </Card>
      )}

      <Card title={copy("overview.walk.title")}>
        <p>{copy("overview.walk.how")}</p>
        <p className="font-semibold">{copy("overview.walk.real-money")}</p>
        <dl className="grid min-w-0 grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
          <dt className="text-base-content/70 sm:self-center">{copy("overview.walk.report")}</dt>
          <dd className="min-w-0">
            <Address name={copy("overview.walk.report")} value={report} />
          </dd>
          <dt className="text-base-content/70 sm:self-center">{copy("overview.walk.address")}</dt>
          <dd className="min-w-0">
            <Address name={copy("overview.walk.address")} value={walk.address} />
          </dd>
          <dt className="text-base-content/70">{copy("overview.walk.started")}</dt>
          <dd>{WHEN.format(walk.startedAt)}</dd>
          <dt className="text-base-content/70">{copy("overview.walk.signed-in")}</dt>
          <dd>{walk.signedInAt === null ? copy("overview.walk.signed-in.no") : WHEN.format(walk.signedInAt)}</dd>
        </dl>
      </Card>

      {walk.unstored.length === 0 ? null : (
        <Card title={copy("overview.walk.unstored.title")}>
          <p className="text-sm text-base-content/70">{copy("overview.walk.unstored.lead")}</p>
          <Dated rows={walk.unstored.map((row) => ({ name: skipped(row.step), at: row.at }))} />
        </Card>
      )}

      <Card title={copy("overview.walk.mails.title")}>{walk.mails.length === 0 ? <p>{copy("overview.walk.mails.none")}</p> : <Dated rows={walk.mails.map((mail) => ({ name: mailName(mail.kind), at: mail.at }))} />}</Card>

      {walk.runsUntil === null ? (
        <DeleteDialog words={{ open: copy("overview.walk.delete"), title: copy("overview.walk.delete.title"), line: copy("overview.walk.delete.sub"), keep: copy("overview.walk.delete.keep"), failed: copy("overview.walk.delete.failed") }} />
      ) : (
        <p className="text-sm text-base-content/70">{copy("overview.walk.delete.held", { when: WHEN.format(walk.runsUntil) })}</p>
      )}
    </>
  );
}

export default async function TestCustomerPage(): Promise<React.JSX.Element> {
  const asking = await appAccount();
  if (!asking.ok || !(await isOwner(asking.account.userId))) notFound();

  const walk = await readWalk(now()).catch(() => undefined);
  return (
    <div className="flex min-w-0 flex-col gap-6" data-testid="test-customer">
      <header className="flex min-w-0 flex-col gap-1.5">
        <p className="eyebrow">{copy("overview.costs.eyebrow")}</p>
        <h1>{copy("overview.walk.title")}</h1>
        <p className="min-w-0 text-base-content/70">{copy("overview.walk.lead")}</p>
        <p className="min-w-0 text-base-content/70">{copy("overview.walk.kept")}</p>
      </header>
      {walk === undefined ? (
        <div role="alert" className="alert alert-soft alert-warning">
          {copy("overview.walk.unread")}
        </div>
      ) : walk === null ? (
        <form action={startWalk} className="flex min-w-0 flex-col gap-3">
          <p>{copy("overview.walk.none")}</p>
          <PressButton label={copy("overview.walk.start")} />
        </form>
      ) : (
        <Customer walk={walk} />
      )}
    </div>
  );
}
