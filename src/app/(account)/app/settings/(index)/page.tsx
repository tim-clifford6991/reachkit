// `docs/SPEC.md §4 Settings has three tabs`: Settings › Your business, at `/app/settings`: what is known
// about the business beside its competitors and voice, two columns from `lg`, each answer changed in a dialog. Each card streams in on its own
// reads, and a failed one leaves only its card on the error line; `businessScreen` decides everything the cards state.
import type React from "react";
import { Suspense } from "react";
import type { Metadata } from "next";
import { now } from "@/lib/config/now";
import { shownPlace } from "@/lib/locale/place";
import { copy } from "@/lib/presentation/copy";
import { profileIsEmpty } from "@/lib/site-profile/business/confirm";
import { requireSetUpAccount } from "../../_session/account";
import { readUnderstanding } from "../../_overview/understanding-provider";
import { readRivals } from "../../_overview/rivals-provider";
import { namedOf } from "../../_overview/rivals-model";
import { readTiles } from "../../_overview/tiles-provider";
import { readBusiness } from "../business-provider";
import { businessScreen, type BusinessScreen, type BusinessScreenInput } from "../business-screen";
import { readMarketLeaders, readSettings } from "../provider";
import { readsLanded } from "../model";
import { marketFigures } from "../market-figures";
import { CARD_COLUMN, CARD_GRID } from "../frame";
import { ANCHORED, SETTINGS_ANCHOR } from "../tabs";
import { recorded } from "@/lib/ops/events";
import { CardSkeleton } from "../../_shell/skeletons";
import { readAgainLine } from "../../_shell/written";
import { readHasLogo } from "../../_shell/provider";
import { Failed, Part } from "../../_shell/Part";
import { partWords } from "../../_shell/words";
import { businessWords, competitorsWords, readAgainWords, voiceWords } from "../words";
import { readBusinessName } from "../voice/name";
import { BusinessPanel } from "../panels/BusinessPanel";
import { CompetitorsPanel } from "../panels/CompetitorsPanel";
import { ReadAgain } from "../panels/ReadAgain";
import { VoicePanel } from "../panels/VoicePanel";
import { spare } from "../../_session/demo";

/** `/app/settings` keeps "Settings · ReachKit": it is the address the menu points at. */
export const metadata: Metadata = { title: copy("meta.app.settings.title") };

/** A card's lines, dated in the account's zone. */
async function screenOf(input: Pick<BusinessScreenInput, "business" | "site" | "market" | "voice">): Promise<BusinessScreen> {
  const account = await requireSetUpAccount();
  return businessScreen({ now: now(), timeZone: account.timeZone, ...input });
}

const soft = <T,>(work: Promise<T>, read: string): Promise<T | null> => recorded(work, read).catch(spare(null));

export default function SettingsBusinessTab(): React.JSX.Element {
  return (
    <div className={CARD_GRID} data-testid="settings-tab-panel-business">
      <div id={SETTINGS_ANCHOR.market} className={`${CARD_COLUMN} lg:scroll-mt-16`}>
        <Part testId="settings-business-failed" words={partWords()}>
          <Suspense fallback={<CardSkeleton testId="settings-business-skeleton" rows={9} />}>
            <Business />
          </Suspense>
        </Part>
      </div>
      <div className={CARD_COLUMN}>
        <div id={SETTINGS_ANCHOR.competitors} className={ANCHORED}>
          <Part testId="settings-competitors-failed" words={partWords()}>
            <Suspense fallback={<CardSkeleton testId="settings-competitors-skeleton" />}>
              <Competitors />
            </Suspense>
          </Part>
        </div>
        <div id={SETTINGS_ANCHOR.voice} className={ANCHORED}>
          <Part testId="settings-voice-failed" words={partWords()}>
            <Suspense fallback={<CardSkeleton testId="settings-voice-skeleton" />}>
              <Voice />
            </Suspense>
          </Part>
        </div>
      </div>
    </div>
  );
}

/** The website's reading may fail alone: the address, the market and where the business sells are declared answers and still change. */
async function Business(): Promise<React.JSX.Element> {
  const [all, business, name, hasLogo, understanding] = await Promise.all([
    recorded(readSettings(), "settings"),
    soft(readBusiness(), "business"),
    readBusinessName(),
    soft(readHasLogo(), "logo"),
    soft(readUnderstanding(), "understanding"),
  ]);
  const settings = readsLanded(all, "answers", "measured");
  const screen = await screenOf({
    site: { settings, name },
    business: business === null ? null : { profile: business.profile, knowledge: business.knowledge, answers: business.answers, empty: profileIsEmpty(business.profile) },
    market: null,
    voice: null,
  });
  if (screen.business === null) throw new Error("settings: the business card has no read");
  const { read } = screen.business;
  return (
    <>
      <BusinessPanel
        business={screen.business}
        hasLogo={hasLogo === true}
        category={settings.market.category}
        overridden={settings.concluded?.categoryOverridden === true}
        place={settings.market.place === undefined ? null : shownPlace(settings.market.place)}
        locale={settings.locale}
        alsoServes={understanding?.where.alsoServes}
        readAgain={
          read === null ? null : (
            <Suspense fallback={null}>
              <Reread readAt={read.readAt} />
            </Suspense>
          )
        }
        stored={business === null ? null : { profile: business.profile, knowledge: business.knowledge, answers: business.answers }}
        words={businessWords()}
      />
      {business === null ? <Failed testId="settings-reading-failed" words={partWords()} /> : null}
    </>
  );
}

/** The re-read's button, in its own boundary: whether there is anything to read again is the card's slowest read. */
async function Reread(p: { readAt: Date | null }): Promise<React.JSX.Element | null> {
  const { siteId, domain, timeZone } = await requireSetUpAccount();
  const offer = await soft(import("@/lib/site-profile/read-again").then((m) => m.readAgainOffer({ siteId, domain, readAt: p.readAt })), "read-again");
  return offer === null ? null : <ReadAgain state={offer.state} line={readAgainLine(offer, timeZone)} words={readAgainWords()} />;
}

async function Voice(): Promise<React.JSX.Element> {
  const [all, business, name] = await Promise.all([recorded(readSettings(), "settings"), soft(readBusiness(), "business"), soft(readBusinessName(), "businessName")]);
  const voice = readsLanded(all, "site");
  const screen = await screenOf({
    business: business === null ? null : { profile: business.profile, knowledge: business.knowledge, empty: profileIsEmpty(business.profile) },
    site: null,
    market: null,
    voice,
  });
  if (screen.voice === null) throw new Error("settings: the voice card has no read");
  return (
    <VoicePanel
      voice={screen.voice}
      writing={voice.voice.writing}
      note={voice.voice.text}
      never={voice.doNotClaim}
      vocabulary={business === null ? null : business.profile.lists.vocabulary.map((item) => item.text)}
      business={name ?? voice.domain}
      words={voiceWords()}
    />
  );
}

async function Competitors(): Promise<React.JSX.Element> {
  const [all, rivals, leaders, tiles] = await Promise.all([
    recorded(readSettings(), "settings"),
    recorded(readRivals(), "rivals"),
    recorded(readMarketLeaders(), "market"),
    soft(readTiles(), "tiles"),
  ]);
  const measured = readsLanded(all, "answers", "measured");
  const screen = await screenOf({
    business: null,
    site: null,
    market: {
      settings: measured,
      searches: rivals.firstPage.of === 0 ? null : rivals.firstPage.of,
      questions: tiles?.asked ?? null,
      figures: marketFigures({
        competitors: measured.competitors,
        measured: measured.measuredRivals,
        firstPage: rivals.firstPage,
        named: namedOf(tiles?.answers ?? null, rivals.rivals),
      }),
      leaders,
    },
    voice: null,
  });
  if (screen.competitors === null) throw new Error("settings: the competitors card has no read");
  return <CompetitorsPanel competitors={screen.competitors} words={competitorsWords()} />;
}
