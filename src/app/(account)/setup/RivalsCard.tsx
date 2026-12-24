// SPEC §5 — the rivals step of `/setup`: the rivals ReachKit concluded, each
// with its reason, already chosen (D28, #1185) — removable, add their own, at
// most five. daisyUI classes in the route (DESIGN.md
// rule 1): `card`, `badge`, `btn`, `input`, `alert`; lucide glyphs at 1.75.
//
// The rules are `@/lib/market/setup/rivals`'s — what a refusal is called,
// when the set is full. This card holds the text being typed and the one
// refusal on show, and hands the set it settles on back to the form, whose
// one submit stores it.
"use client";

import type React from "react";
import { useId, useState, type KeyboardEvent } from "react";
import { Plus, Users, X } from "lucide-react";
import { fill } from "@/lib/presentation/copy/fill";
import type { SetupWords } from "./words";
import {
  addRival,
  isFull,
  removeRival,
  type RivalRefusal,
  type RivalSet,
} from "@/lib/market/setup/rivals";
import type { SetupState } from "@/lib/market/setup/state";
import type { ResolveDomainResponse } from "@/app/api/setup/domain/route";
import { useSettle } from "./_setup/settle";
import { Refused } from "./Refused";

const REFUSAL_COPY = {
  not_a_domain: "setup.competitors.refused.not-a-domain",
  does_not_resolve: "setup.competitors.refused.does-not-resolve",
  own_domain: "setup.competitors.refused.own-domain",
  already_present: "setup.competitors.refused.already-present",
  set_full: "setup.competitors.refused.set-full",
  could_not_ask: "setup.refused.could-not-ask",
  signed_out: "setup.refused.signed-out",
} as const satisfies Record<RivalRefusal | "could_not_ask" | "signed_out", keyof SetupWords>;

/** REQ-026 c10: what the card says while there is nothing to offer. */
const SUGGESTION_STATUS = {
  awaiting_market: { key: "setup.competitors.awaiting-market", testId: "setup-competitors-awaiting" },
  seeking: { key: "setup.competitors.seeking", testId: "setup-competitors-seeking" },
  none_found: { key: "setup.competitors.none-found", testId: "setup-competitors-none-found" },
} as const satisfies Record<
  Exclude<SetupState["suggestions"]["state"], "offered">,
  { key: keyof SetupWords; testId: string }
>;

/** The field asks for the first rival by example and for the next by
 *  "another". */
const ADD_PLACEHOLDER = {
  first: "setup.competitors.add.placeholder.first",
  another: "setup.competitors.add.placeholder",
} as const satisfies Record<string, keyof SetupWords>;

const TEST_ID = "setup-competitors";
const ICON = { strokeWidth: 1.75 } as const;
// A chosen suggestion is a solid ink pill, the rest soft (#1063).
const INK_PILL = "border-base-content bg-base-content text-base-100";
/** A quiet empty (the calm layer, #1059): a flat grey cell and one line —
 *  never a white card or a coloured alert for a thing that is not there. */
const EMPTY = "rounded-box bg-base-200 px-3 py-2 text-sm text-base-content/70";

export function RivalsCard(p: {
  rivals: RivalSet;
  suggestions: SetupState["suggestions"];
  ownDomain: string | null;
  max: number;
  resolveDomain: (host: string) => Promise<ResolveDomainResponse | "signed_out">;
  onRivals: (next: RivalSet) => void;
  words: SetupWords;
}): React.JSX.Element {
  const w = p.words;
  const fieldId = useId();
  const [draft, setDraft] = useState("");
  const [refusal, setRefusal] = useState<keyof typeof REFUSAL_COPY | null>(null);

  const chosen = new Set(p.rivals.map((rival) => rival.domain));
  const full = isFull(p.rivals);
  // SPEC §5: a sixth rival is refused with the limit named. A full set
  // disables the field, so the refusal is said up front rather than after
  // a click that cannot happen.
  const shown: keyof typeof REFUSAL_COPY | null = refusal ?? (full ? "set_full" : null);
  const status =
    p.suggestions.state === "offered" ? null : SUGGESTION_STATUS[p.suggestions.state];
  // D28 (#1185): rivals ReachKit concluded arrive chosen, each with its
  // reason; the pills then offer back only the ones the founder removed.
  const reasons = p.suggestions.reasons ?? null;
  const explained = Object.keys(reasons ?? {}).length > 0;
  const offered =
    reasons === null ? p.suggestions.candidates : p.suggestions.candidates.filter((domain) => !chosen.has(domain));

  function remove(domain: string): void {
    setRefusal(null);
    p.onRivals(removeRival(p.rivals, domain));
  }

  function toggleSuggested(domain: string): void {
    if (chosen.has(domain)) {
      remove(domain);
      return;
    }
    // A suggestion came from the product's own derivation over the
    // founder's market: it is canonical and it resolves by provenance.
    settle(
      addRival(p.rivals, {
        domain,
        origin: "suggested",
        ownDomain: p.ownDomain,
        resolves: true,
      }),
    );
  }

  /** The typed rival, checked: the set with it added, or `null` with the refusal said under the field. */
  async function addTyped(): Promise<RivalSet | null> {
    if (draft.trim() === "") return null;
    const answer = await p.resolveDomain(draft).catch(() => null);
    if (answer === null || answer === "signed_out") {
      setRefusal(answer ?? "could_not_ask");
      return null;
    }
    const result = addRival(p.rivals, { domain: answer.domain, origin: "typed", ownDomain: p.ownDomain, resolves: answer.resolves });
    if (!settle(result)) return null;
    setDraft("");
    return result.ok ? result.set : null;
  }

  function settle(result: ReturnType<typeof addRival>): boolean {
    if (!result.ok) {
      setRefusal(result.because);
      return false;
    }
    setRefusal(null);
    p.onRivals(result.set);
    return true;
  }

  // Leaving the step adds a rival typed and not yet added.
  useSettle(async () => {
    if (draft.trim() === "" || full) return (now) => now;
    const set = await addTyped();
    return set === null ? null : (now) => ({ ...now, state: { ...now.state, rivals: set } });
  });

  /** Enter adds the rival; it must not submit the whole setup. */
  function onFieldKey(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key !== "Enter") return;
    event.preventDefault();
    void addTyped();
  }

  return (
    <section className="grid min-w-0 gap-4" data-testid={TEST_ID}>
      <h3 className="flex items-center justify-between gap-2 font-medium">
        <span className="flex items-center gap-2">
          <Users aria-hidden size={20} {...ICON} />
          {w["setup.competitors.title"]}
        </span>
        <span className="badge badge-ghost num" data-testid="setup-competitors-limit">
          {fill(w["setup.competitors.limit"], { chosen: p.rivals.length, max: p.max })}
        </span>
      </h3>

      {status === null ? null : (
        <p className={EMPTY} data-testid={status.testId}>
          {w[status.key]}
        </p>
      )}

      {reasons === null || p.suggestions.candidates.length === 0 ? null : (
        <p className="text-sm text-base-content/70" data-testid="setup-competitors-concluded">
          {w["setup.competitors.concluded"]}
        </p>
      )}

      {offered.length === 0 ? null : (
        <div className="flex flex-wrap gap-2" data-testid="setup-competitors-suggested">
          {offered.map((domain) => (
            <button
              key={domain}
              type="button"
              className={`btn btn-sm rounded-full num ${chosen.has(domain) ? INK_PILL : "btn-soft"}`}
              aria-pressed={chosen.has(domain)}
              disabled={full && !chosen.has(domain)}
              onClick={() => toggleSuggested(domain)}
            >
              {domain}
            </button>
          ))}
        </div>
      )}

      {p.rivals.length === 0 ? null : (
        <ul
          className={explained ? "flex flex-col gap-3" : "flex flex-wrap gap-2"}
          data-testid="setup-competitors-selected"
        >
          {p.rivals.map((rival) => {
            const reason = reasons?.[rival.domain] ?? null;
            const chip = (
              <span className="badge badge-primary badge-soft badge-lg num h-auto max-w-full gap-1 pr-1">
                <span className="min-w-0 wrap-anywhere">{rival.domain}</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs btn-circle"
                  aria-label={fill(w["setup.competitors.remove"], { rival: rival.domain })}
                  onClick={() => remove(rival.domain)}
                >
                  <X aria-hidden size={16} {...ICON} />
                </button>
              </span>
            );
            return reason === null ? (
              <li key={rival.domain}>{chip}</li>
            ) : (
              <li key={rival.domain} className="flex min-w-0 flex-col items-start gap-1">
                {chip}
                <p className="text-sm text-base-content/70 wrap-anywhere">{reason}</p>
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex flex-col gap-1.5">
        <label className="text-sm text-base-content/70" htmlFor={fieldId}>
          {w["setup.competitors.add.label"]}
        </label>
        <div className="flex gap-2">
          <input
            id={fieldId}
            type="text"
            name="competitor"
            className={`input num w-full ${refusal === null ? "" : "input-error"}`}
            placeholder={w[ADD_PLACEHOLDER[p.rivals.length === 0 ? "first" : "another"]]}
            value={draft}
            disabled={full}
            aria-invalid={refusal !== null}
            onChange={(event) => {
              setDraft(event.target.value);
              setRefusal(null);
            }}
            onKeyDown={onFieldKey}
          />
          <button
            type="button"
            className="btn btn-soft btn-primary"
            disabled={full}
            onClick={() => {
              void addTyped();
            }}
          >
            <Plus aria-hidden size={20} {...ICON} />
            {w["setup.competitors.add.action"]}
          </button>
        </div>
      </div>

      {shown === null ? null : (
        <div
          role="alert"
          className={`alert alert-soft text-sm ${refusal === null ? "alert-warning" : "alert-error"}`}
          data-testid="setup-competitors-refusal"
        >
          <Refused line={REFUSAL_COPY[shown]} words={w} />
        </div>
      )}
    </section>
  );
}
