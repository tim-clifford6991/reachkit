// SPEC §5 *ReachKit identifies the market and rivals*: who the site is measured against, each with its first-page and AI-answer
// figures from the Competitors tab's readers, then the site itself. Add and remove go through `addRival` and
// `removeRival` on the server, under setup's rules; the set is never sent from the browser.
"use client";

import type React from "react";
import { BATTERY } from "@/lib/config/constants";
import { fill } from "@/lib/presentation/copy/fill";
import type { BusinessScreen, CompetitorRow } from "../business-screen";
import { addRivalAction, removeRivalAction } from "../change-actions";
import { EditDialog, listChange, StagedList, type DialogAnswer } from "../EditDialog";
import { CARD, CARD_BODY, CARD_LEAD, CARD_TITLE } from "../frame";
import { useLanding } from "../landing";
import { RIVAL_FIELD } from "../market-state";
import type { CompetitorsWords } from "../words";

type Competitors = NonNullable<BusinessScreen["competitors"]>;

/** Removals first, so a full set makes room; the first refused addition stops the save and says why, and what was stored before it. */
async function saveRivals(form: FormData, stored: readonly string[], w: CompetitorsWords): Promise<DialogAnswer> {
  const { added, removed } = listChange(form, RIVAL_FIELD, stored);
  const one = (domain: string): FormData => {
    const out = new FormData();
    out.set(RIVAL_FIELD, domain);
    return out;
  };
  let done = 0;
  try {
    for (const domain of removed) {
      await removeRivalAction(one(domain));
      done += 1;
    }
    for (const domain of added) {
      const answer = await addRivalAction(one(domain));
      // Already on the list is what a second Save finds where the first one stored it.
      if (answer.answer === "refused" && answer.lineKey !== "settings.competitors.refused.already-present") return { ok: false, line: done === 0 ? w[answer.lineKey] : `${w[answer.lineKey]} ${w["settings.competitors.part-saved"]}` };
      done += 1;
    }
  } catch {
    return { ok: false, line: w[done === 0 ? "settings.answer.refused" : "settings.competitors.part-saved"] };
  }
  return { ok: true };
}

function Figures(p: { row: CompetitorRow }): React.JSX.Element {
  return p.row.pending !== null ? (
    <td colSpan={2} className="text-base-content/70">
      {p.row.pending}
    </td>
  ) : (
    <>
      <td className="num">{p.row.google}</td>
      <td className="num">{p.row.ai}</td>
    </>
  );
}

export function CompetitorsPanel(p: { competitors: Competitors; words: CompetitorsWords }): React.JSX.Element {
  const c = p.competitors;
  const w = p.words;
  useLanding();
  const domains = c.rows.map((row) => row.domain);
  const byDomain = new Map(c.rows.map((row) => [row.domain, row]));
  const head = (
    // daisyUI's head text is 60%: too faint to read; the card's quiet 70% is the floor.
    <tr className="whitespace-nowrap text-base-content/70">
      <th scope="col">{w["settings.competitors.title"]}</th>
      <th scope="col">{w["settings.competitors.google"]}</th>
      <th scope="col">{w["settings.competitors.ai"]}</th>
    </tr>
  );
  return (
    <section className={CARD} data-testid="settings-competitors">
      <div className={CARD_BODY}>
        <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
          <h2 className={CARD_TITLE}>{w["settings.competitors.title"]}</h2>
          <span className="num text-sm text-base-content/70" data-testid="competitor-count">
            {c.count}
          </span>
        </div>
        {c.none === null ? null : <p className={CARD_LEAD}>{c.none}</p>}
        {/* A table wider than a phone scrolls sideways, so the keyboard can reach it. */}
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={w["settings.competitors.title"]}>
          <table className="table-sm table min-w-0" data-testid="setting-competitors">
            <thead>{head}</thead>
            <tbody>
              {c.rows.map((row) => (
                <tr key={row.domain} data-testid={`competitor-${row.domain}`}>
                  <th scope="row" className="font-normal">
                    <span className="num break-all">{row.domain}</span>
                    {row.addedByYou ? <span className="badge badge-soft badge-primary badge-sm ms-2">{w["settings.competitors.added"]}</span> : null}
                  </th>
                  <Figures row={row} />
                </tr>
              ))}
              <tr className="font-semibold" data-testid="competitors-you">
                <th scope="row">{w["settings.competitors.you"]}</th>
                <td className="num">{c.you.google}</td>
                <td className="num">{c.you.ai}</td>
              </tr>
            </tbody>
          </table>
        </div>
        {c.leaders === null ? null : (
          <p className="text-xs text-base-content/70 wrap-anywhere" data-testid="competitors-leaders">
            {c.leaders}
          </p>
        )}
        <p className="text-xs text-base-content/70 wrap-anywhere" data-testid="market-sets">
          {c.checked}
        </p>
        {/* The table's last row already rules it off, so this foot draws no line of its own. */}
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <p className={CARD_LEAD}>{c.foot}</p>
          <EditDialog
            label={w["settings.competitors.title"]}
            lead={c.foot}
            testId="competitors-dialog"
            save={(form) => saveRivals(form, domains, w)}
            words={w}
          >
            <StagedList
              items={domains}
              name={RIVAL_FIELD}
              addLabel={w["settings.competitors.add-label"]}
              placeholder={w["settings.competitors.placeholder"]}
              max={BATTERY.COMPETITORS_MAX}
              full={fill(w["settings.competitors.full"], { max: String(BATTERY.COMPETITORS_MAX) })}
              words={w}
              detail={(domain) => {
                const row = byDomain.get(domain);
                return row === undefined ? null : (
                  <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-base-content/70">
                    {row.addedByYou ? <span className="badge badge-soft badge-primary badge-sm">{w["settings.competitors.added"]}</span> : null}
                    {row.detail}
                  </span>
                );
              }}
            />
            <p className="text-sm text-base-content/70 wrap-anywhere">{c.you.line}</p>
          </EditDialog>
        </div>
      </div>
    </section>
  );
}
