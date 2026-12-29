// SPEC §2 *The free first page*, steps 3 to 5 at one address: the wait, the page beside its offer in the app's own frame, or what kept it.
import type React from "react";
import Link from "next/link";
import { CalendarClock, CircleCheck, CircleOff } from "lucide-react";
import { Brand } from "@/app/_brand/Brand";
import { QuietPage } from "@/app/_quiet/QuietCard";
import { ThemeToggle } from "@/app/_theme/ThemeToggle";
import { themeNames } from "@/app/_theme/names";
import { framedSections } from "@/app/(hosted)/hosted-page/[[...slug]]/body";
import { BACK_MARKER } from "@/lib/account/identity/addresses";
import { FIRST_PAGE, FREE_PAGE, WEEK_PLAN } from "@/lib/config/constants";
import type { ChatGptAnswer, FirstPage, FirstPageStage } from "@/lib/first-page";
import type { FlowState } from "@/lib/free-page/state";
import { shortAddress } from "@/lib/free-page/visit";
import { formatMailDay } from "@/lib/mail/blocks/format";
import { ASK, FAILED } from "@/lib/mail/templates/first-page/flow";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { copyInto } from "@/lib/presentation/copy/reader";
import { hostFor } from "@/lib/publish/destinations/hosted/label";
import { renderMarkdownHtml } from "@/lib/publish/render/markdown";
import { SiteMark } from "@/ui/SiteMark";
import { Surface } from "@/ui/layout";
import { ByPlaces } from "../../_chrome/launch-leaf";
import { refusalIn } from "../../pricing/state";
import { phased, slotsOf } from "../../scan/[domain]/_modules/pricing";
import { sendWords } from "../actions";
import { StepCard } from "../Card";
import { OneField } from "../OneField";
import { CopyPage } from "./copy-page";
import { Account, AnotherEmail, Kept, LockedMenu, Opened, Stages, Start, Timed, Waiting, type LockedItem, type Mine, type Row } from "./flow-leaves";

type Flow = Extract<FlowState, { kind: "flow" }>;

/** Filled in the browser, where the address is known to be the reader's. */
const EMAIL_SLOT = "{email}";
const RELOAD = { httpEquiv: "refresh", content: "10" } as const;

const clock = (iso: string): string => copy("flow.time", { time: iso.slice(11, 16) });

/** The five stages as they stand: ChatGPT is asked while the page is written, so both may be under way. */
function rowsOf(stages: readonly FirstPageStage[], words: boolean): Row[] {
  const done = <K extends string>(kind: K) => stages.find((stage): stage is Extract<FirstPageStage, { done: K }> => "done" in stage && stage.done === kind);
  const read = done("read"), question = done("question"), asked = done("asked"), written = done("written"), checked = done("checked");
  const reading = stages.find((stage) => "at" in stage);
  const pagesRead = read === undefined ? "" : words ? copy("flow.wait.read.words") : read.pages === 1 ? copy("flow.wait.read.one") : copy("flow.wait.read.done", { n: read.pages });
  const row = (isDone: boolean, isNow: boolean, now: CopyKey, then: string): Row => ({ now: copy(now), then, at: isDone ? "done" : isNow ? "now" : "next" });
  const first = row(read !== undefined, true, "flow.wait.read.now", pagesRead);
  return [
    read === undefined && reading !== undefined && reading.pages > 1 ? { ...first, now: copy("flow.wait.read.pages", { n: reading.pages }) } : first,
    row(question !== undefined, read !== undefined, "flow.wait.question.now", copy("flow.wait.question.done")),
    row(asked !== undefined, question !== undefined, "flow.wait.asked.now", copy(asked?.chatgpt === null ? "flow.wait.asked.none" : "flow.wait.asked.done")),
    row(written !== undefined, question !== undefined, "flow.wait.written.now", copy("flow.wait.written.done")),
    row(checked !== undefined, written !== undefined, words ? "flow.wait.checked.words" : "flow.wait.checked.now", copy("flow.wait.checked.done")),
  ];
}

const NAMES_SHOWN = 3;

function ChatGptCard(p: { answer: ChatGptAnswer }): React.JSX.Element {
  const { answer } = p, today = answer.askedAt.slice(0, 10) === new Date().toISOString().slice(0, 10);
  const names = new Intl.ListFormat("en").format(answer.names.slice(0, NAMES_SHOWN));
  return (
    <section className="card bg-base-100 shadow-(--shadow-card)">
      <div className="card-body gap-3">
        <h2 className="text-xl font-bold">{copy("flow.wait.chatgpt")}</h2>
        <p className="wrap-anywhere">{answer.namesBusiness ? copy("flow.wait.chatgpt.you") : names === "" ? copy("flow.wait.chatgpt.none") : copy("flow.wait.chatgpt.names", { names })}</p>
        <p className="text-base-content/70 text-sm">
          {today ? <Timed text={copy("flow.wait.chatgpt.once", { time: "{time}" })} iso={answer.askedAt} served={clock(answer.askedAt)} /> : copy("flow.wait.chatgpt.dated", { day: formatMailDay(answer.askedAt.slice(0, 10)) })}
        </p>
        <details className="collapse-arrow border-base-300 collapse border">
          <summary className="collapse-title font-semibold">{copy("flow.wait.chatgpt.whole")}</summary>
          {/* Another model's words: plain text, its links and marks never live. */}
          <p className="collapse-content text-sm wrap-anywhere whitespace-pre-line">{answer.text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`#]+/g, "")}</p>
        </details>
      </div>
    </section>
  );
}

/** The address, and the visit behind it, go to the person who gave it alone. */
const mineOf = (state: Flow, own: string | null): Mine => ({
  leadId: state.leadId,
  served: own === null || state.email === null ? null : { own, email: state.email, short: shortAddress(state.email), again: `/first-page/email?visit=${state.scanId}` },
});

function Wait(p: { state: Flow; stages: readonly FirstPageStage[]; startedAt: string; mine: Mine; at: string }): React.JSX.Element {
  const { state, stages, startedAt } = p;
  const rows = rowsOf(stages, state.words);
  const question = stages.find((stage) => "done" in stage && stage.done === "question");
  const asked = stages.find((stage) => "done" in stage && stage.done === "asked");
  const latest = rows.filter((row) => row.at === "done").at(-1);
  return (
    <Surface arms={{ compact: { kind: "columns", count: 1 }, medium: { kind: "same-as-below" }, wide: { kind: "same-as-below" } }}>
      <main className="mx-auto flex w-full max-w-xl min-w-0 flex-col gap-4 px-4 py-8 sm:py-12" data-testid="flow-wait">
        {/* Without script nothing asks, so the page loads itself again. */}
        <noscript><meta {...RELOAD} /></noscript>
        <p role="status" className="sr-only">{latest?.then}</p>
        <section className="card bg-base-100 shadow-(--shadow-card)">
          <div className="card-body gap-4">
            <h1 className="text-3xl font-bold text-balance">{copy("flow.wait.title")}</h1>
            <p className="text-base-content/70">
              <Waiting mine={p.mine} at={p.at} slowFrom={Date.parse(startedAt) + FREE_PAGE.slowAfterS * 1000} usual={<Timed text={copy(state.words ? "flow.wait.line.words" : "flow.wait.line", { time: "{time}" })} iso={startedAt} served={clock(startedAt)} />} slow={copy("flow.wait.slow")} />
            </p>
            <ol className="flex flex-col gap-3">
              <Stages rows={rows} words={{ done: copy("flow.wait.done"), now: copy("flow.wait.now"), next: copy("flow.wait.next") }} />
            </ol>
          </div>
        </section>
        {question === undefined || !("question" in question) ? null : (
          <section className="card bg-base-100 shadow-(--shadow-card)">
            <div className="card-body gap-2">
              <h2 className="text-xl font-bold">{copy("flow.wait.question")}</h2>
              <p className="font-semibold wrap-anywhere">{copy("flow.quoted", { text: question.question })}</p>
              {state.words ? null : <p className="text-base-content/70">{copy("flow.wait.question.why")}</p>}
            </div>
          </section>
        )}
        {asked === undefined || !("chatgpt" in asked) || asked.chatgpt === null ? null : <ChatGptCard answer={asked.chatgpt} />}
        <p className="text-sm wrap-anywhere"><Account mine={p.mine} text={copy("flow.wait.close", { email: EMAIL_SLOT })} whole plain={copy("flow.wait.close.plain")} /></p>
        <AnotherEmail mine={p.mine} label={copy("flow.another-email")} className="link link-primary self-start text-sm" />
      </main>
    </Surface>
  );
}

/** The short offer above the page on a phone, or the whole one beside or under it. */
function ShortOffer(p: { mine: Mine }): React.JSX.Element {
  return phased((arm) => {
    const s = slotsOf(arm);
    return (
      <div className="flex flex-col gap-2">
        <Start mine={p.mine} label={copy("flow.offer.button", { price: s.price })} />
        <p className="text-base-content/70 text-sm">{arm.ends === null ? copy("flow.offer.short.standing") : copy("flow.offer.short", s)}</p>
      </div>
    );
  });
}

const START = "/first-page";
const SAID = { [BACK_MARKER]: "flow.offer.back", refused: "offer.checkout.refused", limited: "offer.checkout.refused.limit", sold: "offer.checkout.refused.sold" } as const satisfies Record<string, CopyKey>;

function Offer(p: { state: Flow; mine: Mine; checkout: unknown }): React.JSX.Element {
  const { state, mine } = p;
  const marker = p.checkout === BACK_MARKER ? BACK_MARKER : refusalIn(typeof p.checkout === "string" ? p.checkout : null);
  const small = "text-base-content/70 text-sm";
  return (
    <section id="offer" className="card bg-base-100 shadow-(--shadow-card) scroll-mt-20" data-testid="flow-offer">
      <div className="card-body gap-3">
        {marker === null ? null : <p role="status" className={`alert alert-soft ${marker === BACK_MARKER ? "alert-info" : "alert-warning"}`}>{copy(SAID[marker])}</p>}
        <h2 className="text-2xl font-bold">{copy("flow.offer.title")}</h2>
        <p className="wrap-anywhere">{copy("flow.offer.line", { host: hostFor({ label: null, domain: state.domain }), weekPages: WEEK_PLAN.days })}</p>
        {phased((arm) => {
          const s = slotsOf(arm);
          return (
            <div className="flex flex-col gap-3">
              <Start mine={mine} label={copy("flow.offer.button", { price: s.price })} />
              <p className="font-semibold">{arm.ends === null ? copy("flow.offer.price.standing", { price: s.price }) : copy("flow.offer.price", s)}</p>
              {arm.ends === null ? null : <ByPlaces gone={null} open={<p className="text-sm">{copy("flow.offer.call", s)}</p>} hold />}
              <p className="text-sm">{copy("flow.offer.refund", s)}</p>
            </div>
          );
        })}
        <p className="text-sm">{copy("flow.offer.after")}</p>
        <p className="text-sm">{copy("flow.offer.help")}</p>
        <p className={small}>{copy("flow.offer.honest")}</p>
        {state.email === null ? null : (
          <p className={`${small} flex flex-wrap gap-x-1 wrap-anywhere`}>
            <Account mine={mine} text={copy("flow.offer.account", { email: EMAIL_SLOT })} />
            <AnotherEmail mine={mine} label={copy("flow.another-email")} className="link" plain={START} />
          </p>
        )}
      </div>
    </section>
  );
}

function Sources(p: { facts: FirstPage["facts"] }): React.JSX.Element {
  const pages = [...new Set(p.facts.map((fact) => fact.url))].map((url) => ({ url, facts: p.facts.filter((fact) => fact.url === url) }));
  return (
    <section id="facts" className="card bg-base-100 shadow-(--shadow-card) scroll-mt-20">
      <div className="card-body gap-4">
        <h2 className="text-xl font-bold">{copy("flow.page.sources")}</h2>
        {pages.map(({ url, facts }) => (
          <div key={url ?? "told"} className="flex min-w-0 flex-col gap-1">
            {url === null ? (
              <p className="text-sm font-semibold">{copy("flow.page.sources.told")}</p>
            ) : (
              <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="link font-mono text-sm break-all">{url.replace(/^https?:\/\//, "").replace(/\/$/, "")}</a>
            )}
            <ul className="list-disc ps-5">{facts.map((fact) => <li key={fact.text} className="wrap-anywhere">{fact.text}</li>)}</ul>
          </div>
        ))}
      </div>
    </section>
  );
}

const LOCKED = [
  { id: "overview", name: "shell.nav.overview" },
  { id: "calendar", name: "shell.nav.week" },
  { id: "settings", name: "shell.nav.settings" },
] as const satisfies readonly { id: LockedItem["id"]; name: CopyKey }[];

/** The app's frame before the start: its own bar, menu and theme control, with nothing in it that only a customer has. */
function OwnFrame(p: { state: Flow; mine: Mine; children: React.ReactNode }): React.JSX.Element {
  const home = `/first-page/${p.state.leadId}`;
  const items = LOCKED.map(({ id, name }): LockedItem => {
    const said = copy(name);
    return { id, name: said, label: copy("flow.menu.locked", { name: said }), title: copy("flow.locked.title", { name: said }), line: copy(`flow.locked.${id}`) };
  });
  const site = (
    <span className="flex min-w-0 items-center gap-2">
      <SiteMark domain={p.state.domain} hasLogo={false} size={20} />
      <span className="text-base-content/70 min-w-0 font-mono text-sm max-lg:truncate lg:break-all" title={p.state.domain}>{p.state.domain}</span>
    </span>
  );
  const badge = <span className="badge badge-sm shrink-0">{copy("first-page.not-live")}</span>;
  return (
    <div data-own-frame data-paid className="flex min-h-svh min-w-0 flex-col lg:flex-row">
      <header className="border-base-300 bg-base-100 sticky top-0 z-20 flex h-18 flex-col justify-center gap-2 border-b px-4 lg:hidden">
        <div className="flex items-center justify-between">
          <Brand href={home} name={copy("chrome.wordmark")} />
          <ThemeToggle names={themeNames()} />
        </div>
        <div className="flex min-w-0 items-center justify-between gap-2">{site}{badge}</div>
      </header>
      <aside aria-label={copy("shell.panel.label")} className="border-base-300 bg-base-100 contents flex-col gap-5 border-e p-4 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-60 lg:shrink-0">
        <div className="hidden flex-col gap-4 ps-3 lg:flex"><Brand href={home} name={copy("chrome.wordmark")} />{site}{badge}</div>
        <LockedMenu name={copy("shell.workspace")} here={copy("flow.menu.page")} back={copy("flow.locked.back")} items={items} start={phased((arm) => <Start mine={p.mine} label={copy("flow.offer.button", { price: slotsOf(arm).price })} />)} />
        <div className="mt-auto hidden lg:block"><ThemeToggle names={themeNames()} up /></div>
      </aside>
      <Surface
        arms={{
          compact: { kind: "declared", note: "the short offer, the page, its sources and questions, then the offer" },
          medium: { kind: "same-as-below" },
          wide: { kind: "declared", note: "the page beside the sticky offer at minmax(0,22rem)" },
        }}
      >
        {p.children}
        <WhoWeAre />
      </Surface>
    </div>
  );
}

const ABOUT = [["/how-it-works", "chrome.nav.works"], ["/terms", "legal.terms.title"], ["/privacy", "legal.privacy.title"], ["/imprint", "legal.imprint.title"]] as const satisfies readonly (readonly [string, CopyKey])[];

/** The frame stands without the site's footer, so it carries that one's links in one line, clear of the phone's bar. */
const WhoWeAre = (): React.JSX.Element => (
  <footer className="flex flex-wrap justify-center gap-x-5 px-4 pb-24 text-sm lg:pb-6" data-testid="flow-about">
    {ABOUT.map(([href, name]) => <Link key={href} href={href} className="link link-hover text-base-content/70 inline-flex min-h-11 items-center">{copy(name)}</Link>)}
  </footer>
);

const HEADING = "page";

function Ready(p: { state: Flow; page: FirstPage; mine: Mine; checkout: unknown }): React.JSX.Element {
  const { state, page, mine } = p, { language } = page.business;
  const say = (key: CopyKey, vars?: Record<string, string | number>): string => copyInto(language, key, vars);
  const markdown = `# ${page.title}\n\n${page.bodyMarkdown}`;
  const html = framedSections({ bodyMd: page.bodyMarkdown, title: page.title, say }).map((part) => part.html).join("\n");
  return (
    <OwnFrame state={state} mine={mine}>
      <main className="mx-auto grid w-full max-w-7xl min-w-0 gap-6 px-4 pt-5 pb-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:gap-8 lg:px-10 lg:py-8" data-testid="flow-page">
        <Opened mine={mine} heading={HEADING} />
        <div className="flex min-w-0 flex-col gap-5">
          <header className="flex min-w-0 flex-col gap-2">
            <h1 id={HEADING} tabIndex={-1} className="scroll-mt-20 text-2xl font-bold text-balance outline-none md:text-4xl">{copy("flow.page.title")}</h1>
            <p className="text-base-content/70 wrap-anywhere">{copy(state.words ? "flow.page.line.words" : "flow.page.line", { question: page.question })}</p>
            {language === "en" ? null : <p className="text-base-content/70 text-sm">{copy("flow.page.language", { language: new Intl.DisplayNames(["en"], { type: "language" }).of(language) ?? language })}</p>}
          </header>
          <div className="lg:hidden"><ShortOffer mine={mine} /></div>
          {!page.facts.some((fact) => fact.url !== null) ? null : (
            <p className="text-sm">
              {page.facts.length === 1 ? copy("flow.page.facts.one") : copy("flow.page.facts", { n: page.facts.length })} <a href="#facts" className="link link-primary">{copy("flow.page.facts.link")}</a>
            </p>
          )}
          <article lang={language} className="card bg-base-100 shadow-(--shadow-card)" data-testid="first-page-article">
            <div className="card-body gap-2 md:px-8">
              <h2 className="text-2xl font-bold text-balance">{page.title}</h2>
              {/* Rendered by the hosted page's own template, which drops raw HTML. */}
              <div className="prose max-w-none min-w-0" dangerouslySetInnerHTML={{ __html: html }} />
            </div>
          </article>
          <div className="flex min-w-0 flex-col gap-1 text-sm">
            <p className="text-base-content/70">{state.endsAt !== undefined ? copy("flow.page.under.sent", { day: formatMailDay(state.endsAt.toISOString().slice(0, 10)) }) : copy(state.words ? "flow.page.under.words" : "flow.page.under")}</p>
            <p>{copy("flow.page.wrong")}</p>
            {state.email === null ? null : <p>{copy("flow.page.mailed")}</p>}
          </div>
          <CopyPage html={renderMarkdownHtml(markdown, copy)} markdown={markdown} words={{ label: copy("first-page.copy"), copied: copy("setup.destination.guide.copied"), done: copy("flow.page.copied"), failed: copy("first-page.copy.failed") }} />
          {page.facts.length === 0 ? null : <Sources facts={page.facts} />}
          {page.nextQuestions.length === 0 ? null : (
            <section className="card bg-base-100 shadow-(--shadow-card)">
              <div className="card-body gap-3">
                <h2 className="text-xl font-bold">{copy(page.nextQuestions.length === 1 ? "flow.page.next.one" : "flow.page.next")}</h2>
                <ul className="list-disc ps-5">{page.nextQuestions.map((question) => <li key={question} className="wrap-anywhere">{question}</li>)}</ul>
                <p className="text-base-content/70">{copy("flow.page.next.line", { weekPages: WEEK_PLAN.days })}</p>
              </div>
            </section>
          )}
        </div>
        <div className="min-w-0 lg:sticky lg:top-8 lg:self-start"><Offer state={state} mine={mine} checkout={p.checkout} /></div>
      </main>
    </OwnFrame>
  );
}

/** The way on for someone with one website: the address stands inside the sentence, as a link. */
function WriteToUs(): React.JSX.Element {
  const address = copy("chrome.footer.contact.address"), [before = "", after = ""] = copy("flow.failed.contact", { address: "\u0000" }).split("\u0000");
  return <p>{before}<a href={`mailto:${address}`} className="link link-primary">{address}</a>{after}</p>;
}

const anotherSite = <Link href="/first-page" className="btn btn-soft btn-primary">{copy("flow.another-site")}</Link>;

export function FlowView(p: { state: Flow; own: string | null; checkout: unknown; at: string }): React.JSX.Element {
  const { state } = p, { standing } = state, mine = mineOf(state, p.own);
  switch (standing.kind) {
    case "writing":
      return <Wait state={state} stages={standing.stages} startedAt={standing.startedAt} mine={mine} at={p.at} />;
    case "page":
      return <Ready state={state} page={standing.page} mine={mine} checkout={p.checkout} />;
    case "ask":
      return (
        <StepCard testId="flow-ask">
          <Kept mine={mine} />
          <h1 className="text-3xl font-bold text-balance">{copy(ASK[standing.because].title)}</h1>
          <p>{copy(ASK[standing.because].line)}</p>
          <OneField action={sendWords.bind(null, state.leadId, standing.because)} label={copy(ASK[standing.because].label)} button={copy("flow.ask.button")} field={{ name: "sells", placeholder: copy(ASK[standing.because].example), maxLength: FIRST_PAGE.sentenceChars, rows: 4 }} />
          <Link href="/first-page" className="btn btn-ghost">{copy("flow.another-site")}</Link>
        </StepCard>
      );
    case "kept":
      return <><Kept mine={mine} /><QuietPage icon={CalendarClock} heading={state.day == null ? copy("flow.kept.title.undated") : copy("flow.kept.title", { day: formatMailDay(state.day) })} lines={[copy("flow.kept.line")]} actions={<Link href="/how-it-works" className="btn btn-soft btn-primary">{copy("flow.kept.button")}</Link>} testId="flow-kept" /></>;
    case "failed":
      return <><Kept mine={mine} /><QuietPage icon={CircleOff} heading={copy(FAILED[standing.reason].title)} lines={[copy(FAILED[standing.reason].line), <WriteToUs key="contact" />]} actions={anotherSite} testId="flow-failed" /></>;
  }
}

/** Paid, setup not finished: the old link leads on to it. */
export function SetupWaits(p: { first: boolean }): React.JSX.Element {
  return <QuietPage icon={CircleCheck} tone="ok" heading={copy("flow.paid.title")} lines={p.first ? [copy("flow.paid.line")] : []} actions={<Link href="/setup" className="btn btn-primary">{copy("flow.paid.button")}</Link>} testId="flow-setup" />;
}
