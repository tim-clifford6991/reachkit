// SPEC §5 — *Did We Get Your Business Right?*: what the first check read, one press to confirm it, and each line's way to
// the place that changes it. Nothing waits for the answer.
import type React from "react";
import Link from "next/link";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { listValue, textValue } from "../settings/business-screen";
import { CARD, CARD_BODY, CARD_LEAD, CARD_TITLE, TARGET } from "../settings/frame";
import { SettingLine } from "../settings/panels/SettingRow";
import { SETTINGS_ANCHOR, SETTINGS_TAB_HREF } from "../settings/tabs";
import { DESTINATION_HREF } from "../_shell/destinations";
import type { BusinessCheckModel } from "./business-check";
import { ConfirmBusiness } from "./ConfirmBusiness";
import type { WaitingPage } from "./waiting";
import { confirmWords } from "./words";

const TITLE_ID = "business-check";
const SETTINGS = SETTINGS_TAB_HREF.market;

/** `add` names the link where the line holds nothing yet. */
function Correct(p: { href: string; label: string; add: string | null }): React.JSX.Element {
  const words: CopyKey = p.add === null ? "settings.change" : "settings.business.add";
  return (
    <Link className={`btn btn-ghost ${TARGET} shrink-0 text-primary`} href={p.href} aria-label={p.add ?? copy("settings.change.name", { label: p.label })}>
      {copy(words)}
    </Link>
  );
}

export function BusinessCheck(p: { check: BusinessCheckModel; page: WaitingPage | null }): React.JSX.Element {
  const { check, page } = p;
  const market = copy("settings.market.your-market"), sells = copy("settings.business.products"), competitors = copy("settings.competitors.title");
  const noSells = check.sells.length === 0, noCompetitors = check.competitors.length === 0;
  // A first page written before this market was read does not use it, and the free page was read before they paid.
  const uses = page?.arrived !== undefined && !page.free && page.arrived.getTime() >= Date.parse(check.adoptedAt);
  return (
    <section className={CARD} aria-labelledby={TITLE_ID} data-testid="overview-business">
      <div className={CARD_BODY}>
        <h2 id={TITLE_ID} className={CARD_TITLE}>{copy("overview.business.title")}</h2>
        <p className={CARD_LEAD}>{copy("overview.business.lead")}</p>
        <div className="flex min-w-0 flex-col">
          <SettingLine label={market} value={textValue(check.market)} testId="business-check-market" action={<Correct href={`${SETTINGS}#${SETTINGS_ANCHOR.market}`} label={market} add={null} />} />
          <SettingLine
            label={sells}
            value={noSells ? { kind: "empty", text: copy("overview.business.sells.none") } : listValue(check.sells)}
            testId="business-check-sells"
            action={<Correct href={DESTINATION_HREF.business} label={sells} add={noSells ? copy("settings.business.add.label", { group: sells }) : null} />}
          />
          <SettingLine
            label={competitors}
            value={
              noCompetitors
                ? { kind: "empty", text: check.looked ? copy("overview.business.competitors.none") : copy("overview.business.competitors.unchecked", { due: check.due }) }
                : { kind: "node", text: <ul className="flex min-w-0 flex-col gap-1 font-mono break-all">{check.competitors.map((domain) => <li key={domain}>{domain}</li>)}</ul> }
            }
            testId="business-check-competitors"
            action={<Correct href={`${SETTINGS}#${SETTINGS_ANCHOR.competitors}`} label={competitors} add={noCompetitors ? copy("settings.competitors.add-label") : null} />}
          />
        </div>
        {uses ? (
          <p className="flex min-w-0 flex-wrap items-center gap-x-2 border-t border-base-300 text-sm text-base-content/70" data-testid="business-check-page">
            {copy("overview.business.first-page")}
            <Link className="link link-primary inline-flex min-h-11 items-center" href={page.href}>{copy("overview.business.first-page.open")}</Link>
          </p>
        ) : null}
        <ConfirmBusiness adoptedAt={check.adoptedAt} words={confirmWords()} />
      </div>
    </section>
  );
}
