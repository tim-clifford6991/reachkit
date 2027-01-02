// DESIGN *Your Business* — `/app/business`: five blocks, the same for every kind of business, each read and failing alone,
// each changed in one dialog. What the business saves is its own, and no later read replaces it.
import type React from "react";
import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { shownPlace } from "@/lib/locale/place";
import { contentOf } from "@/lib/measure/published";
import { copy } from "@/lib/presentation/copy";
import { recorded } from "@/lib/ops/events";
import { hostedHostFor } from "@/lib/publish/destinations/store";
import { SiteMark } from "@/ui/SiteMark";
import { readPublished } from "../_overview/content-provider";
import { readUnderstanding } from "../_overview/understanding-provider";
import { PREVIEW_PATH } from "../../setup/gate";
import { requireSetUpAccount } from "../_session/account";
import { spare } from "../_session/demo";
import { formatDate, formatShortDay, formatTime } from "@/lib/presentation/format";
import { Part } from "../_shell/Part";
import { readHasLogo, readPublishNext } from "../_shell/provider";
import { CardSkeleton } from "../_shell/skeletons";
import { partWords } from "../_shell/words";
import { readAgainLine } from "../_shell/written";
import { readBusiness } from "../settings/business-provider";
import { CARD, CARD_BODY, CARD_COLUMN, CARD_GRID, CARD_LEAD, CARD_TITLE } from "../settings/frame";
import { ReadAgain } from "../settings/panels/ReadAgain";
import { readBusinessName } from "../settings/voice/name";
import { readAgainWords } from "../settings/words";
import { AsksDialog, BasicsDialog, OffersDialog, ReachDialog } from "./Dialogs";
import { askLines, offerLines } from "@/lib/site-profile/knowledge/lines";
import { offerAdds, reachAdds } from "./profile";
import { founderAsks, offerWords } from "./screen";
import { blockWords } from "./words";

export const metadata: Metadata = { title: copy("meta.app.business.title") };

/** What a block shows before it says how many more there are. */
const OFFERS_SHOWN = 4, ASKS_SHOWN = 3, PAGES_SHOWN = 3;

const soft = <T,>(work: Promise<T>, read: string): Promise<T | null> => recorded(work, read).catch(spare(null));

/** `?add=` opens the block a homepage still needs something in. */
export default async function BusinessPage({ searchParams }: { searchParams: Promise<{ add?: string | string[] }> }): Promise<React.JSX.Element> {
  const { add } = await searchParams;
  const { siteId, domain, homepage } = await requireSetUpAccount();
  const live = homepage !== undefined && (await hostedHostFor(siteId))?.state === "live";
  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="business">
      <header className="flex min-w-0 flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1>{copy("shell.nav.business")}</h1>
          <p className={CARD_LEAD}>{copy(homepage === undefined ? "business.lead" : live ? "business.home.lead" : "business.home.lead.waiting")}</p>
        </div>
        {homepage === undefined ? null : live ? (
          <a className="btn btn-outline min-h-11" href={`https://${domain}/`} target="_blank" rel="noreferrer" data-testid="business-homepage">
            {copy("business.home.open")}
            <ExternalLink size={16} strokeWidth={1.75} aria-hidden />
          </a>
        ) : (
          <Link className="btn btn-outline min-h-11" href={PREVIEW_PATH} data-testid="business-homepage">{copy("setup.preview.back")}</Link>
        )}
      </header>
      <div className={CARD_GRID}>
        <div className={CARD_COLUMN}>
          <Slot id="basics" rows={4}><Basics /></Slot>
          <Slot id="reach" rows={3}><Reach startOpen={add === "reach"} /></Slot>
          <Slot id="offers" rows={4}><Offers startOpen={add === "offers"} /></Slot>
        </div>
        <div className={CARD_COLUMN}>
          <Slot id="asks" rows={5}><Asks /></Slot>
          <Slot id="pages" rows={3}><Pages /></Slot>
        </div>
      </div>
      <Suspense fallback={null}>
        <LastRead />
      </Suspense>
    </div>
  );
}

function Slot(p: { id: string; rows: number; children: React.ReactNode }): React.JSX.Element {
  return (
    <Part testId={`business-${p.id}-failed`} words={partWords()}>
      <Suspense fallback={<CardSkeleton testId={`business-${p.id}-skeleton`} rows={p.rows} />}>{p.children}</Suspense>
    </Part>
  );
}

function Block(p: { id: string; title: string; change?: React.ReactNode; children: React.ReactNode }): React.JSX.Element {
  return (
    <section className={CARD} data-testid={`business-${p.id}`}>
      <div className={CARD_BODY}>
        <div className="flex min-w-0 items-center justify-between gap-2">
          <h2 className={CARD_TITLE}>{p.title}</h2>
          {p.change}
        </div>
        {p.children}
      </div>
    </section>
  );
}

const Told = (): React.JSX.Element => <span className="badge badge-ghost badge-sm shrink-0">{copy("settings.knowledge.from-you")}</span>;
const Empty = (p: { children: React.ReactNode }): React.JSX.Element => <p className={CARD_LEAD}>{p.children}</p>;

async function Basics(): Promise<React.JSX.Element> {
  const [{ domain, homepage }, { profile, own }, name, hasLogo, understanding] = await Promise.all([requireSetUpAccount(), recorded(readBusiness(), "business"), readBusinessName(), soft(readHasLogo(), "logo"), soft(readUnderstanding(), "understanding")]);
  const job = profile.job?.text ?? "", home = homepage !== undefined;
  const place = own.place ?? (home ? "" : shownPlace(understanding?.where.place));
  return (
    <Block id="basics" title={name ?? domain} change={<BasicsDialog name={name ?? ""} job={job} place={place} {...(homepage?.kind === undefined ? {} : { kind: homepage.kind })} words={blockWords(home)} />}>
      <div className="flex min-w-0 items-center gap-3">
        <SiteMark domain={domain} hasLogo={hasLogo === true} size={40} />
        <p className="min-w-0 grow font-mono text-sm break-all text-base-content/70">{domain}</p>
        {own.name === undefined ? null : <Told />}
      </div>
      {job !== "" ? <Said yours={profile.job?.source === "yours"}>{job}</Said> : home ? <Empty>{copy("business.home.job.empty")}</Empty> : profile.readAt === null ? <Empty>{copy("settings.business.unread")}</Empty> : null}
      {place === "" ? null : <Said yours={own.place !== undefined}>{place}</Said>}
    </Block>
  );
}

function Said(p: { yours: boolean; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex min-w-0 items-start gap-2">
      <p className="min-w-0 grow wrap-anywhere whitespace-pre-line">{p.children}</p>
      {p.yours ? <Told /> : null}
    </div>
  );
}

/** The card's last line, which arrives when Google answers: the profile has something to add, or could not be read. */
const FromProfile = (p: { line: Promise<string | null> }): React.JSX.Element => <Suspense fallback={null}><ProfileLine line={p.line} /></Suspense>;
async function ProfileLine(p: { line: Promise<string | null> }): Promise<React.JSX.Element | null> {
  const line = await p.line;
  return line === null ? null : <p className={CARD_LEAD} data-testid="business-profile-line">{line}</p>;
}

async function Reach({ startOpen }: { startOpen: boolean }): Promise<React.JSX.Element> {
  const { domain, homepage } = await requireSetUpAccount();
  const [{ knowledge, own }, site] = await Promise.all([recorded(readBusiness(), "business"), homepage === undefined ? import("@/lib/site-profile/store").then((m) => m.readMainSite(domain)) : null]);
  const phone = own.phone ?? site?.phone ?? "", hours = knowledge.hours.map((item) => item.text).join("\n");
  const lines = [
    { label: copy("business.reach.phone"), value: phone, yours: own.phone !== undefined },
    { label: copy("business.reach.address"), value: own.address ?? "", yours: true },
    { label: copy("business.reach.area"), value: own.area ?? "", yours: true },
    { label: copy("business.reach.hours"), value: hours, yours: own.hours !== undefined },
  ].filter((line) => line.value !== "");
  const address = own.address ?? "", area = own.area ?? "";
  const adds = reachAdds({ phone, address, area, hours }, { phone: own.phone !== undefined, address: address !== "", area: area !== "", hours: own.hours !== undefined }, homepage !== undefined);
  return (
    <Block id="reach" title={copy("business.reach.title")} change={<ReachDialog phone={phone} address={address} area={area} hours={hours} adds={adds} startOpen={startOpen} words={blockWords(homepage !== undefined)} />}>
      {lines.length === 0 ? <Empty>{copy("business.reach.empty")}</Empty> : null}
      {lines.map((line) => (
        <div key={line.label} className="flex min-w-0 flex-col">
          <span className="text-sm font-semibold">{line.label}</span>
          <Said yours={line.yours}>{line.value}</Said>
        </div>
      ))}
      <FromProfile line={adds.then(({ more, unread }) => (unread ? copy("business.profile.unread") : more ? copy("business.profile.more") : null))} />
    </Block>
  );
}

async function Offers({ startOpen }: { startOpen: boolean }): Promise<React.JSX.Element> {
  const [{ siteId, homepage }, business, understanding] = await Promise.all([requireSetUpAccount(), recorded(readBusiness(), "business"), soft(readUnderstanding(), "understanding")]);
  const words = offerWords(homepage?.kind ?? understanding?.kind ?? null), lines = offerLines(business), title = copy(words.title), adds = offerAdds(siteId, lines);
  return (
    <Block id="offers" title={title} change={<OffersDialog title={title} lead={words.lead === null ? null : copy(words.lead)} lines={lines} adds={adds} asksPrice={words.asksPrice} startOpen={startOpen} words={blockWords(homepage !== undefined)} />}>
      {lines.length === 0 ? <Empty>{copy("business.offer.empty")}</Empty> : null}
      <ul hidden={lines.length === 0} className="flex min-w-0 flex-col gap-1.5">
        {lines.slice(0, OFFERS_SHOWN).map((line) => (
          <li key={line.name} className="flex min-w-0 flex-wrap items-center justify-between gap-x-3">
            <span className="min-w-0 wrap-anywhere">{line.name}</span>
            <span className="flex min-w-0 items-center gap-2">
              {line.price === "" ? null : <span className="num min-w-0 text-sm wrap-anywhere">{line.price}</span>}
              {line.yours ? <Told /> : null}
            </span>
          </li>
        ))}
      </ul>
      {lines.length > OFFERS_SHOWN ? <span className="badge badge-ghost badge-sm">{copy("settings.line.more", { n: lines.length - OFFERS_SHOWN })}</span> : null}
      <FromProfile line={adds.then((names) => (names.length === 0 ? null : copy("business.profile.more")))} />
    </Block>
  );
}

async function Asks(): Promise<React.JSX.Element> {
  const [{ homepage }, business] = await Promise.all([requireSetUpAccount(), recorded(readBusiness(), "business")]);
  const founder = founderAsks(business.answers).map(({ id, key, answer }) => ({ id, question: copy(key), answer })), lines = askLines(business);
  const all = [...founder.filter((ask) => ask.answer !== ""), ...lines];
  return (
    <Block id="asks" title={copy("business.asks.title")} change={<AsksDialog founder={founder} lines={lines} words={blockWords(homepage !== undefined)} />}>
      {all.length === 0 ? <Empty>{copy("business.asks.empty")}</Empty> : null}
      <ul hidden={all.length === 0} className="flex min-w-0 flex-col gap-2">
        {all.slice(0, ASKS_SHOWN).map((ask) => (
          <li key={ask.question} className="flex min-w-0 flex-col">
            <span className={`min-w-0 wrap-anywhere ${ask.answer === "" ? "" : "text-sm font-semibold"}`}>{ask.question}</span>
            {ask.answer === "" ? null : <Said yours>{ask.answer}</Said>}
          </li>
        ))}
      </ul>
      {all.length > 1 ? <p className={CARD_LEAD}>{copy("business.asks.count", { n: all.length, k: all.filter((ask) => ask.answer !== "").length })}</p> : null}
    </Block>
  );
}

async function Pages(): Promise<React.JSX.Element> {
  const [{ timeZone }, read, publishing] = await Promise.all([requireSetUpAccount(), recorded(readPublished(), "pages"), readPublishNext()]);
  const live = contentOf(read);
  // Unread rows are an error, never the no-pages line.
  if (live === null) throw new Error("business: pages unreadable");
  const { next } = publishing;
  return (
    <Block id="pages" title={copy("business.pages.title")}>
      {live.pages.length > 0 ? (
        <>
          <ul className="flex min-w-0 flex-col">
            {live.pages.slice(0, PAGES_SHOWN).map((page) => (
              <li key={page.id} className="flex min-w-0 items-center justify-between gap-3">
                {page.draftId === undefined ? <span className="min-w-0 wrap-anywhere">{page.title}</span> : <Link className="link link-hover flex min-h-11 min-w-0 items-center wrap-anywhere" href={`/app/draft/${page.draftId}`}>{page.title}</Link>}
                <span className="num shrink-0 text-sm text-base-content/70">{formatShortDay(page.publishedAt, timeZone)}</span>
              </li>
            ))}
          </ul>
          <Link className="link link-primary inline-flex min-h-11 w-fit items-center" href="/app/pages">{copy("business.pages.all")}</Link>
        </>
      ) : next === null && publishing.because === "publishing_paused" ? (
        <Link className={`link w-fit ${CARD_LEAD}`} href="/app/settings/pages">{copy("next-publish.paused")}</Link>
      ) : (
        <Empty>{next === null ? copy("overview.tile.pages.none.of") : copy("overview.pages.none", { day: formatShortDay(next, timeZone), time: formatTime(next, timeZone) })}</Empty>
      )}
    </Block>
  );
}

/** When the website was last read, and the button that reads it again: whether there is anything to read is its slowest read. */
async function LastRead(): Promise<React.JSX.Element | null> {
  const { siteId, domain, timeZone, homepage } = await requireSetUpAccount();
  // Its own homepage is never read, so the foot says whose the name is.
  if (homepage !== undefined) return domain === "" ? null : <p className="text-xs text-base-content/70 wrap-anywhere" data-testid="business-home-name">{copy("business.home.name", { domain, address: copy("chrome.footer.contact.address") })}</p>;
  const business = await soft(readBusiness(), "business");
  if (business === null) return null;
  const { readAt, pagesRead } = business.profile;
  const offer = await soft(import("@/lib/site-profile/read-again").then((m) => m.readAgainOffer({ siteId, domain, readAt })), "read-again");
  const on = readAt === null ? null : formatDate(readAt, timeZone);
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <p className="text-xs text-base-content/70 wrap-anywhere" data-testid="business-read-line">
        {on === null ? copy("settings.business.read-never") : pagesRead === null ? copy("settings.business.read-at", { on }) : copy("settings.business.read-line", { on, count: pagesRead })}
      </p>
      {offer === null ? null : <ReadAgain state={offer.state} line={readAgainLine(offer, timeZone)} words={readAgainWords()} />}
    </div>
  );
}
