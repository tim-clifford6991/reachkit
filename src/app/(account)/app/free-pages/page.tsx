// The owner's free pages for contacts, at `/app/free-pages`: make one, pick its question, copy its private link, see what came of it.
// Owner-only and in no navigation: any other account is answered `notFound()`, as on the cost page.
import type React from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isOwner } from "@/lib/account/owner";
import { env } from "@/lib/config/env";
import { now } from "@/lib/config/now";
import { ownersPages, type OwnersPage } from "@/lib/free-page/owners";
import { formatMailDay } from "@/lib/mail/blocks/format";
import { copy } from "@/lib/presentation/copy";
import { CopyValue } from "../../_destination/CnameRecord";
import { copyValueWords } from "../../_destination/words";
import { appAccount } from "../_session/account";
import { CARD_BODY } from "../costs/parts";
import { KeepFresh } from "../test-customer/Press";
import { goOn, makePage } from "./actions";
import { AskForm } from "./AskForm";
import { CHANNELS, isChannel } from "./channels";

export const metadata: Metadata = { title: copy("meta.app.free-pages.title") };

/** The channel is asked again after every press, so a wrong one is never stored unseen. */
const UNCHOSEN = "";

const dayOf = (at: Date): string => formatMailDay(at.toISOString().slice(0, 10));

function Made({ page }: { page: OwnersPage }): React.JSX.Element {
  const link = `${env.NEXT_PUBLIC_APP_URL}/first-page/${page.id}`;
  return (
    <li className="card card-border min-w-0 bg-base-100">
      <div className={`${CARD_BODY} gap-3`}>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="card-title min-w-0 text-(length:--h3) break-all">{page.domain}</h2>
          {isChannel(page.ref) ? <span className="badge badge-ghost">{copy(`flow.owner.channel.${page.ref}`)}</span> : null}
          {page.paid ? <span className="badge badge-success">{copy("flow.owner.paid")}</span> : null}
        </div>
        <p className="wrap-anywhere">{page.state === "ready" ? copy("flow.owner.state.ready", { question: page.question ?? "" }) : copy(`flow.owner.state.${page.state}`)}</p>
        {page.state !== "choose" ? null : (
          <AskForm action={goOn.bind(null, page.id)} button={copy("flow.owner.write")}>
            <fieldset className="flex min-w-0 flex-col gap-1">
              <legend className="font-semibold">{copy("flow.owner.pick")}</legend>
              {page.choices.map((question, i) => (
                <label key={question} className="flex min-h-11 min-w-0 items-center gap-3">
                  <input type="radio" name="question" value={question} defaultChecked={i === 0} className="radio radio-primary shrink-0" />
                  <span className="min-w-0 wrap-anywhere">{question}</span>
                </label>
              ))}
            </fieldset>
          </AskForm>
        )}
        {page.state === "stopped" ? <AskForm action={goOn.bind(null, page.id)} button={copy("flow.owner.again")} /> : null}
        {page.state !== "ready" ? null : (
          <>
            <div className="flex min-w-0 flex-wrap items-center gap-x-3">
              <a href={link} target="_blank" rel="noopener noreferrer" className="link min-w-0 break-all">{link}</a>
              <CopyValue text={link} field={copy("flow.owner.link")} name={`${copy("setup.destination.guide.copy")}: ${copy("flow.owner.link")}`} words={copyValueWords()} />
            </div>
            <p className="flex flex-wrap gap-x-4 text-sm text-base-content/70">
              <span>{page.openedAt === null ? copy("flow.owner.unopened") : copy("flow.owner.opened", { day: dayOf(page.openedAt) })}</span>
              <span>{copy("flow.owner.ends", { day: dayOf(page.endsAt) })}</span>
            </p>
          </>
        )}
      </div>
    </li>
  );
}

export default async function FreePagesPage(): Promise<React.JSX.Element> {
  const asking = await appAccount();
  if (!asking.ok || !(await isOwner(asking.account.userId))) notFound();

  const pages = await ownersPages(now()).catch((error: unknown) => {
    console.error(JSON.stringify({ event: "owners_pages_unread", detail: String(error) }));
    return null;
  });
  return (
    <div className="flex min-w-0 flex-col gap-6" data-testid="free-pages">
      <KeepFresh polls={pages?.some((page) => page.state === "working") === true} />
      <header className="flex min-w-0 flex-col gap-1.5">
        <p className="eyebrow">{copy("overview.costs.eyebrow")}</p>
        <h1>{copy("flow.owner.title")}</h1>
        <p className="min-w-0 text-base-content/70">{copy("flow.owner.lead")}</p>
      </header>
      <section className="card card-border min-w-0 bg-base-100">
        <div className={CARD_BODY}>
          <AskForm action={makePage} button={copy("flow.owner.find")} website={copy("flow.owner.site")}>
            <label className="flex min-w-0 flex-col gap-1">
              <span className="font-semibold">{copy("flow.owner.channel")}</span>
              <select name="channel" required defaultValue={UNCHOSEN} className="select min-h-11 w-full">
                <option value={UNCHOSEN} disabled>{copy("flow.owner.channel.none")}</option>
                {CHANNELS.map((channel) => <option key={channel} value={channel}>{copy(`flow.owner.channel.${channel}`)}</option>)}
              </select>
            </label>
          </AskForm>
        </div>
      </section>
      {pages === null ? (
        <div role="alert" className="alert alert-soft alert-warning">{copy("flow.owner.unread")}</div>
      ) : pages.length === 0 ? (
        <p>{copy("flow.owner.empty")}</p>
      ) : (
        <ul className="flex min-w-0 flex-col gap-4">{pages.map((page) => <Made key={page.id} page={page} />)}</ul>
      )}
    </div>
  );
}
