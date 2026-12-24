// SPEC §5 — Site's card (the address, where the buyers are, the place) and
// Check's market (the category, editable, and the twelve questions read-only). daisyUI classes
// in the route (DESIGN.md rule 1): `card`, `badge`, `btn`, `input`,
// `alert`, `collapse`; lucide glyphs at 1.75.
//
// Which card renders and what a domain change clears are
// `@/lib/market/setup/state`'s pure functions. This file holds the text a
// founder is part-way through typing, and which of the two is open.
"use client";

import { COUNTRIES, LANGUAGES, SUPPORTED_LOCALES, localeKey } from "@/lib/locale/locales";
import type React from "react";
import { useId, useMemo, useState, useTransition, type Dispatch, type KeyboardEvent, type SetStateAction } from "react";
import { ListOrdered } from "lucide-react";
import { fill } from "@/lib/presentation/copy/fill";
import { SiteMark } from "@/ui/SiteMark";
import { fromStored } from "@/lib/presentation/generated/text";
import { renderQuestion } from "@/lib/presentation/generated/question";
import { rederiveQuestions } from "@/lib/market/questions/rederive";
import {
  onDomainChanged,
  onMarketStated,
  validateAddress,
  type AddressRefusal,
  type SetupState,
} from "@/lib/market/setup/state";
import type { ResolveDomainResponse } from "@/app/api/setup/domain/route";
import type { SetupQuestions } from "./_setup/facts";
import type { SetupWords } from "./words";
import { useSettle } from "./_setup/settle";
import { Refused } from "./Refused";

const ADDRESS_REFUSAL_COPY = {
  not_a_domain: "setup.address.refused.not-a-domain",
  does_not_resolve: "setup.address.refused.unreachable",
  could_not_ask: "setup.refused.could-not-ask",
  signed_out: "setup.refused.signed-out",
} as const satisfies Record<AddressRefusal | "could_not_ask" | "signed_out", keyof SetupWords>;

const ICON = { strokeWidth: 1.75, size: 20, "aria-hidden": true } as const;
const CARD = "card border border-base-300 bg-base-100 shadow-(--shadow-card)";
const ROW = "flex min-w-0 flex-wrap items-center justify-between gap-3";
const QUIET = "text-sm text-base-content/70";
const CHANGE = "btn btn-sm btn-ghost";
/** A field's own label, as board Setup1 draws it: the ink, not the quiet line under it. */
const LABEL = "text-sm font-semibold";
const NOTE = "text-(length:--t-sm) text-base-content/70";
const FIELD = "flex flex-col gap-1.5";

const ADDRESS_TEST_ID = "setup-address";
const MARKET_TEST_ID = "setup-market";

export function SiteCard(p: {
  state: SetupState;
  setState: Dispatch<SetStateAction<SetupState>>;
  words: SetupWords;
  resolveDomain: (host: string) => Promise<ResolveDomainResponse | "signed_out">;
  /** Whether the profile read for this address kept the site's own logo. */
  hasLogo: boolean;
  /** D66: the country and language, as `localeKey` spells it. */
  locale: string;
  setLocale: (locale: string) => void;
  /** D67: the city or area served; `by` says whether the founder typed it. */
  place: string;
  setPlace: (place: string, by: "founder" | "read") => void;
}): React.JSX.Element {
  const { state, setState } = p;
  const w = p.words;
  const addressId = useId();
  const localeId = useId();
  const placeId = useId();
  const [addressDraft, setAddressDraft] = useState(state.siteDomain ?? "");
  const [addressRefusal, setAddressRefusal] = useState<keyof typeof ADDRESS_REFUSAL_COPY | null>(null);
  const [editingAddress, setEditingAddress] = useState(state.address.state !== "measured");

  // Issue 1196: the address check is a request; its button waits on it.
  const [resolving, startResolving] = useTransition();

  function commitAddress(): void {
    if (resolving) return;
    startResolving(commitAddressNow);
  }

  /** The typed address, checked: its domain and what was read of it, or `null` with the refusal said under the field. */
  async function checkAddress(): Promise<{ domain: string; answer: ResolveDomainResponse } | null> {
    const answer = await p.resolveDomain(addressDraft).catch(() => null);
    if (answer === "signed_out") {
      setAddressRefusal(answer);
      return null;
    }
    const checked = answer === null ? null : validateAddress(answer.domain, answer.resolves);
    if (answer === null || checked === null || !checked.ok) {
      setAddressRefusal(checked?.ok === false ? checked.because : "could_not_ask");
      return null;
    }
    setAddressRefusal(null);
    setEditingAddress(false);
    return { domain: checked.domain, answer };
  }

  async function commitAddressNow(): Promise<void> {
    const checked = await checkAddress();
    if (checked === null) return;
    const { domain, answer } = checked;
    // REQ-026 c6: the market then stands by the address they gave.
    setState((current) => onDomainChanged(current, { domain, report: answer.report }));
    // D66: a new address is a new reading of where its buyers are.
    if (typeof answer.locale === "string") p.setLocale(answer.locale);
    // D67: and of where it serves.
    if (typeof answer.place === "string") p.setPlace(answer.place, "read");
  }

  // Leaving the step checks an address typed and not yet checked; the country and place stay as the screen shows them.
  useSettle(async () => {
    const typed = addressDraft.trim();
    if (!editingAddress || typed === "" || typed === state.siteDomain) return (now) => now;
    const checked = await checkAddress();
    return checked === null ? null : (now) => ({ ...now, state: onDomainChanged(now.state, { domain: checked.domain, report: checked.answer.report }) });
  });

  return (
    <section className={CARD} data-testid={ADDRESS_TEST_ID}>
      <div className="card-body gap-5 p-5">
        {state.address.state === "measured" && !editingAddress ? (
          <div className={FIELD}>
            <p className={LABEL}>{w["setup.address.label"]}</p>
            <div className="flex min-h-13 min-w-0 items-center gap-3 rounded-field bg-base-200 py-1 pr-1 pl-3">
              <SiteMark domain={state.address.domain} hasLogo={p.hasLogo} size={36} />
              <p className="num min-w-0 flex-1 text-(length:--t-body) wrap-anywhere" data-testid="setup-address-value">
                {state.address.domain}
              </p>
              <button
                type="button"
                className="btn btn-ghost h-11 text-(length:--t-body) text-primary"
                onClick={() => setEditingAddress(true)}
              >
                {w["setup.address.change"]}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className={FIELD}>
              <label className={LABEL} htmlFor={addressId}>
                {w["setup.address.label"]}
              </label>
              <div className="flex gap-2">
                <input
                  id={addressId}
                  type="text"
                  name="domain"
                  className={`input num h-11 w-full ${addressRefusal === null ? "" : "input-error"}`}
                  placeholder={w["setup.address.placeholder"]}
                  value={addressDraft}
                  aria-invalid={addressRefusal !== null}
                  onChange={(event) => {
                    setAddressDraft(event.target.value);
                    setAddressRefusal(null);
                  }}
                  onKeyDown={onEnter(commitAddress)}
                />
                <button
                  type="button"
                  className="btn btn-soft btn-primary h-11"
                  disabled={resolving}
                  onClick={commitAddress}
                >
                  {resolving ? <span className="loading loading-spinner loading-xs" aria-hidden /> : null}
                  {w["setup.address.change"]}
                </button>
              </div>
            </div>
            {addressRefusal === null ? null : (
              <div role="alert" className="alert alert-error alert-soft text-sm">
                <Refused line={ADDRESS_REFUSAL_COPY[addressRefusal]} words={w} />
              </div>
            )}
            {/* REQ-021 c7: the address they paid with is not assumed to
                be the site, said where the field is. */}
            <p className={NOTE} data-testid="setup-address-assurance">
              {w["setup.address.assurance"]}
            </p>
          </>
        )}
        {/* D66: one question, filled with what was read of the site. The
            founder's answer wins. The list is the closed one every vendor
            read is made from. */}
        <div className={FIELD}>
          <label className={LABEL} htmlFor={localeId}>
            {w["setup.locale.label"]}
          </label>
          <select
            id={localeId}
            name="locale"
            className="select h-11 w-full"
            value={p.locale}
            data-testid="setup-locale"
            onChange={(event) => p.setLocale(event.target.value)}
          >
            {SUPPORTED_LOCALES.map((each) => (
              <option key={localeKey(each)} value={localeKey(each)}>
                {fill(w["setup.locale.option"], {
                  country: COUNTRIES[each.country].location,
                  language: LANGUAGES[each.language].name,
                })}
              </option>
            ))}
          </select>
          <p className={NOTE}>{w["setup.locale.note"]}</p>
        </div>
        {/* D67: asked with the question above. A place here is where
            every search, rival and AI question is then measured. */}
        <div className={FIELD}>
          <label className={LABEL} htmlFor={placeId}>
            {w["setup.place.label"]}
          </label>
          <input
            id={placeId}
            name="place"
            type="text"
            className="input h-11 w-full"
            maxLength={80}
            value={p.place}
            data-testid="setup-place"
            onChange={(event) => p.setPlace(event.target.value, "founder")}
          />
          <p className={NOTE}>{w["setup.place.note"]}</p>
        </div>
      </div>
    </section>
  );
}

/** Check's market: the category ReachKit concluded or the founder stated, and the twelve. */
export function MarketCard(p: {
  state: SetupState;
  setState: Dispatch<SetStateAction<SetupState>>;
  questions: SetupQuestions | null;
  words: SetupWords;
}): React.JSX.Element {
  const { state, setState } = p;
  const w = p.words;
  const marketId = useId();
  const [marketDraft, setMarketDraft] = useState("");
  const [editingMarket, setEditingMarket] = useState(state.market.state === "empty");

  function commitMarket(): void {
    const category = marketDraft.trim();
    if (category === "") return;
    setState((current) => onMarketStated(current, category));
    setEditingMarket(false);
  }

  // Leaving the step states a market typed and not yet stated.
  useSettle(async () => {
    const category = marketDraft.trim();
    const open = state.market.state === "empty" || editingMarket;
    if (!open || category === "" || (state.market.state !== "empty" && state.market.category === category)) return (now) => now;
    setEditingMarket(false);
    return (now) => ({ ...now, state: onMarketStated(now.state, category) });
  });

  function openMarket(): void {
    setMarketDraft(state.market.state === "empty" ? "" : state.market.category);
    setEditingMarket(true);
  }

  // SPEC §5: the questions are the measured market's, shown while the
  // market card is still that scan's. §12 ruling 4: a category the founder
  // corrects re-derives them over the market that same scan bought — in
  // the browser, buying nothing. An address this scan did not measure has
  // no twelve here at all.
  const stated = state.market.state === "stated" ? state.market.category : null;
  const questions = useMemo((): SetupQuestions["items"] | null => {
    const q = p.questions;
    if (q === null) return null;
    if (state.market.state === "inferred") {
      return state.market.fromScanId === q.scanId ? q.items : null;
    }
    if (stated === null || q.derivable === null) return null;
    if (state.address.state !== "measured" || state.address.fromScanId !== q.scanId) return null;
    const derived = rederiveQuestions({ ...q.derivable, category: stated });
    return derived.length === 0
      ? null
      : derived.map((question, index) => ({
          n: index + 1,
          search: question.search,
          wording: fromStored("questions.wording", question.wording),
        }));
  }, [p.questions, state.market, state.address, stated]);

  const questionList = questions === null ? null : <QuestionList items={questions} words={w} />;

  // The market is named once, on the board's line, with Change beside it (D28: one press to override).
  const read = state.market.state === "empty" ? null : state.market;
  const reason = read?.state === "inferred" ? (read.reason ?? "") : "";
  const marketLine =
    read === null ? null : (
      <div
        className="flex min-w-0 flex-col gap-1"
        data-testid={read.state === "inferred" ? "setup-market-concluded" : "setup-market-stated"}
      >
        <div className={ROW}>
          <p className="min-w-0 flex-1 text-sm wrap-anywhere">
            <strong>{`${read.category}.`}</strong> {read.state === "inferred" ? <span className="text-base-content/70">{w["setup.market.concluded"]}</span> : null}
          </p>
          <button type="button" className={CHANGE} onClick={openMarket}>
            {w["setup.market.change"]}
          </button>
        </div>
        {reason === "" ? null : <p className={`${QUIET} wrap-anywhere`}>{reason}</p>}
      </div>
    );

  // Check opens only after Site has an address, so the market can always be stated here.
  return (
    <div className="grid min-w-0 gap-3" data-testid={MARKET_TEST_ID}>
      {state.market.state === "empty" || editingMarket ? (
        <>
          {state.market.state === "empty" ? (
            <p data-testid="setup-market-state-it">{w["setup.market.state-it"]}</p>
          ) : null}
          <div className="flex flex-col gap-1.5">
            <label className={QUIET} htmlFor={marketId}>
              {w["setup.market.label"]}
            </label>
            <div className="flex gap-2">
              <input
                id={marketId}
                type="text"
                name="category"
                className="input w-full"
                placeholder={w["setup.market.placeholder"]}
                value={marketDraft}
                onChange={(event) => setMarketDraft(event.target.value)}
                onKeyDown={onEnter(commitMarket)}
              />
              <button type="button" className="btn btn-soft btn-primary" onClick={commitMarket}>
                {w["setup.market.change"]}
              </button>
            </div>
          </div>
        </>
      ) : (
        marketLine
      )}
      {questionList}
    </div>
  );
}

/** Enter commits the one field; it must not submit the whole setup. */
function onEnter(commit: () => void) {
  return (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    commit();
  };
}

/** SPEC §5: the twelve, read-only. Each wording reaches the screen only
 *  beside the search it was phrased from (REQ-093 c3). */
function QuestionList(p: { items: SetupQuestions["items"]; words: SetupWords }): React.JSX.Element {
  const w = p.words;
  return (
    <details className="collapse collapse-arrow bg-base-200" data-testid="setup-market-questions">
      <summary className="collapse-title flex items-center gap-2 text-sm font-medium">
        <ListOrdered {...ICON} size={16} />
        {/* Issue 873: the real count, here as on the report — this list is
            as long as the pass's own questions, never twelve by assertion. */}
        {fill(w["ai-answers.questions.title"], { total: String(p.items.length) })}
      </summary>
      <ol className="collapse-content grid gap-3">
        {p.items.map((question) => {
          const [wording, provenance] = renderQuestion({
            wording: question.wording,
            provenance: question.search,
          });
          return (
            // `min-w-0`: this row is a **grid item** of the `<ol>` above, and
            // a grid item's `min-width` is `auto`, so it refuses to shrink
            // below its content however hard the column squeezes. At 320px
            // that pushed the row ten pixels past the screen — and the
            // document does not scroll sideways, so those ten pixels were
            // cut off rather than reachable (WCAG 1.4.10 Reflow, #328). The
            // band the gate sweeps starts at 390, which is why nothing saw
            // it.
            <li key={question.n} className="flex min-w-0 gap-3">
              <span className="num text-sm text-base-content/70">{question.n}</span>
              <span className="flex min-w-0 flex-col">
                <span className="text-sm">{wording.text}</span>
                <span className="num text-xs text-base-content/70 wrap-anywhere">{provenance.text}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </details>
  );
}
