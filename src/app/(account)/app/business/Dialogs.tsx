// DESIGN *Your Business* — the four blocks' dialogs. Each sends only what the customer changed, so saving one block never
// clears another, and each closes only on Save, Cancel, ✕ or Escape, so a press outside never loses typed words.
"use client";

import type React from "react";
import { Suspense, use, useEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { KindField } from "@/app/_business/KindField";
import { KNOWLEDGE_BASE, OWN_FACTS } from "@/lib/config/constants";
import { pathOrHost } from "@/lib/host";
import { fill } from "@/lib/presentation/copy/fill";
import type { AskChange, OfferChange } from "@/lib/site-profile/business/change";
import type { FounderQuestion } from "@/lib/site-profile/knowledge/types";
import { saveAsksAction, saveBusinessFactsAction, saveOffersAction } from "../settings/business-actions";
import { EditDialog, fromSetting, TextField, type DialogAnswer } from "../settings/EditDialog";
import { CARD_LEAD } from "../settings/frame";
import { ON } from "../settings/panel-state";
import { same } from "@/lib/site-profile/knowledge/own";
import type { AskLine, OfferLine } from "@/lib/site-profile/knowledge/lines";
import type { ReachAdds, ReachField } from "./profile";
import type { BlockWords } from "./words";

const FIELD = "flex min-w-0 flex-col gap-1";
const LABEL = "min-w-0 text-sm font-semibold wrap-anywhere";
const BODY = "flex min-w-0 flex-col gap-4 overflow-y-auto";

const said = (form: FormData, name: string): string => String(form.get(name) ?? "").trim();

/** Where a line comes from: the page it was read on, or the business itself. */
function From(p: { url: string | null; yours: boolean; words: BlockWords }): React.JSX.Element {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-2">
      {p.yours ? <span className="badge badge-ghost badge-sm">{p.words["settings.knowledge.from-you"]}</span> : null}
      {p.url === null ? null : (
        <a className="link link-hover num min-w-0 break-all text-xs" href={p.url} target="_blank" rel="noreferrer">
          {pathOrHost(p.url)}
        </a>
      )}
    </span>
  );
}

function Remove(p: { item: string; onRemove: () => void; words: BlockWords }): React.JSX.Element {
  return (
    <button type="button" className="btn btn-ghost btn-circle size-11 shrink-0" aria-label={fill(p.words["settings.business.remove"], { item: p.item })} onClick={p.onRemove}>
      <X size={16} strokeWidth={1.75} aria-hidden />
    </button>
  );
}

/** The Add press; at the most the writer is given, why it stops stands beside it. */
function AddLine(p: { label: string; full: string | null; onAdd: () => void; words: BlockWords }): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
      <button type="button" className="btn btn-soft btn-primary min-h-11 shrink-0" aria-label={fill(p.words["settings.business.add.label"], { group: p.label })} disabled={p.full !== null} onClick={p.onAdd}>
        <Plus size={16} strokeWidth={1.75} aria-hidden />
        {p.words["settings.business.add"]}
      </button>
      {p.full === null ? null : <p className={CARD_LEAD}>{p.full}</p>}
    </div>
  );
}

interface Fact {
  name: "name" | "job" | "place" | "phone" | "address" | "area" | "hours";
  label: string;
  value: string;
  max: number;
  rows?: number;
  phone?: true;
  hint?: string;
}

/** What the customer's Google profile says for a field, and the press that fills the field with it. Nothing is stored until Save. */
function ProfileSays(p: { fact: Fact; adds: Promise<ReachAdds>; onUse: (value: string) => void; words: BlockWords }): React.JSX.Element | null {
  const value = use(p.adds).says[p.fact.name as ReachField];
  if (value === undefined) return null;
  return (
    <div className="flex min-w-0 flex-col items-start gap-2 md:flex-row md:items-center md:justify-between" data-testid={`business-profile-${p.fact.name}`}>
      <p className="min-w-0 text-sm wrap-anywhere whitespace-pre-line">{fill(p.words["business.profile.says"], { value })}</p>
      <button type="button" className="btn btn-soft btn-sm min-h-11 shrink-0" aria-label={fill(p.words["business.profile.use.label"], { field: p.fact.label })} onClick={() => p.onUse(value)}>
        {p.words["business.profile.use"]}
      </button>
    </div>
  );
}

function FactField(p: { fact: Fact; adds?: Promise<ReachAdds>; words: BlockWords }): React.JSX.Element {
  const { fact } = p;
  const field = useRef<HTMLDivElement>(null);
  // Each press mounts the field afresh on the profile's words, and focus on it is what says so.
  const [used, setUsed] = useState({ value: fact.value, press: 0 });
  useEffect(() => {
    if (used.press > 0) field.current?.querySelector<HTMLElement>("input, textarea")?.focus();
  }, [used]);
  return (
    <div ref={field} className="flex min-w-0 flex-col gap-2">
      <label className={FIELD}>
        <span className={LABEL}>{fact.label}</span>
        <TextField key={used.press} name={fact.name} label={fact.label} value={used.value} maxLength={fact.max} {...(fact.rows === undefined ? {} : { rows: fact.rows })} {...(fact.phone ? { type: "tel" as const } : {})} />
        {fact.hint === undefined ? null : <span className={CARD_LEAD}>{fact.hint}</span>}
      </label>
      {p.adds === undefined ? null : (
        <Suspense fallback={null}>
          <ProfileSays fact={fact} adds={p.adds} onUse={(value) => setUsed(({ press }) => ({ value, press: press + 1 }))} words={p.words} />
        </Suspense>
      )}
    </div>
  );
}

/** A dialog of single facts; an untouched one is not sent, so the site's word for it still stands. */
function FactsDialog(p: { label: string; lead?: string; testId: string; facts: readonly Fact[]; adds?: Promise<ReachAdds>; kind?: string; startOpen?: boolean; words: BlockWords }): React.JSX.Element {
  const w = p.words;
  async function save(form: FormData): Promise<DialogAnswer> {
    const out = new FormData();
    for (const fact of p.facts) if (said(form, fact.name).replace(/\r/g, "") !== fact.value.trim()) out.set(fact.name, said(form, fact.name));
    if (p.kind !== undefined && said(form, "kind") !== p.kind) out.set("kind", said(form, "kind"));
    return [...out.keys()].length === 0 ? { ok: true } : fromSetting(await saveBusinessFactsAction(out), w);
  }
  return (
    <EditDialog label={p.label} lead={p.lead ?? null} testId={p.testId} save={save} keep startOpen={p.startOpen === true} words={w}>
      <div className={BODY}>
        {p.facts.map((fact) => (
          <FactField key={fact.name} fact={fact} {...(p.adds === undefined ? {} : { adds: p.adds })} words={w} />
        ))}
        <p className={CARD_LEAD}>{w["business.undo.hint"]}</p>
        {p.kind === undefined ? null : (
          <KindField kind={p.kind} labelClass={LABEL} words={w}>
            <p className={CARD_LEAD}>{w["business.home.kind.hint"]}</p>
          </KindField>
        )}
      </div>
    </EditDialog>
  );
}

/** `kind`: what a business with no website gave at setup; absent where the website says it. */
export function BasicsDialog(p: { name: string; job: string; place: string; kind?: string; words: BlockWords }): React.JSX.Element {
  const w = p.words;
  return (
    <FactsDialog
      label={w["business.basics.change"]}
      testId="business-dialog-basics"
      facts={[
        { name: "name", label: w["business.basics.name"], value: p.name, max: OWN_FACTS.NAME_CHARS },
        { name: "job", label: w["business.basics.job"], value: p.job, max: OWN_FACTS.JOB_CHARS, rows: 3 },
        { name: "place", label: w["business.basics.place"], value: p.place, max: OWN_FACTS.NAME_CHARS, hint: w["business.basics.place.hint"] },
      ]}
      {...(p.kind === undefined ? {} : { kind: p.kind })}
      words={w}
    />
  );
}

export function ReachDialog(p: { phone: string; address: string; area: string; hours: string; adds: Promise<ReachAdds>; startOpen: boolean; words: BlockWords }): React.JSX.Element {
  const w = p.words;
  return (
    <FactsDialog
      label={w["business.reach.title"]}
      lead={w["business.reach.lead"]}
      testId="business-dialog-reach"
      startOpen={p.startOpen}
      adds={p.adds}
      facts={[
        { name: "phone", label: w["business.reach.phone"], value: p.phone, max: OWN_FACTS.PHONE_CHARS, phone: true },
        { name: "address", label: w["business.reach.address"], value: p.address, max: OWN_FACTS.LINE_CHARS, hint: w["business.reach.address.hint"] },
        { name: "area", label: w["business.reach.area"], value: p.area, max: OWN_FACTS.LINE_CHARS },
        { name: "hours", label: w["business.reach.hours"], value: p.hours, max: KNOWLEDGE_BASE.ANSWER_CHARS, rows: 4, hint: w["business.reach.hours.hint"] },
      ]}
      words={w}
    />
  );
}

/** The lines a dialog still holds: those it opened on, by their place, then the new ones. */
function useLines(count: number): { ids: readonly number[]; next: number; add: () => void; remove: (id: number) => void } {
  const [lines, setLines] = useState(() => ({ ids: Array.from({ length: count }, (_, at) => at), next: count }));
  return {
    ids: lines.ids,
    next: lines.next,
    add: () => setLines(({ ids, next }) => ({ ids: [...ids, next], next: next + 1 })),
    remove: (id) => setLines(({ ids, next }) => ({ ids: ids.filter((each) => each !== id), next })),
  };
}

/** A line's price. Taking a held one out is its own press, as emptying the field goes back to the site's. */
function Price(p: { id: number; line: OfferLine | undefined; asked: boolean; words: BlockWords }): React.JSX.Element | null {
  const w = p.words;
  const [off, setOff] = useState(false);
  const held = p.line?.price ?? "";
  if (off) {
    return (
      <>
        <input type="hidden" name={`off.${p.id}`} value={ON} />
        {p.asked ? <PriceField id={p.id} words={w} /> : null}
      </>
    );
  }
  if (!p.asked && held === "") return null;
  return (
    <div className="flex min-w-0 items-end gap-2">
      {p.asked ? <PriceField id={p.id} value={held} words={w} /> : <span className="num min-w-0 grow self-center text-sm wrap-anywhere">{held}</span>}
      {held === "" ? null : <Remove item={held} onRemove={() => setOff(true)} words={w} />}
    </div>
  );
}

function PriceField(p: { id: number; value?: string; words: BlockWords }): React.JSX.Element {
  const label = p.words["business.offer.price"];
  return (
    <label className={`${FIELD} grow`}>
      <span className={LABEL}>{label}</span>
      <TextField name={`price.${p.id}`} label={label} value={p.value} maxLength={OWN_FACTS.LINE_CHARS} />
    </label>
  );
}

/** The services on the customer's Google profile that no line holds, each a press that adds a line. */
function AlsoOnProfile(p: { adds: Promise<readonly string[]>; held: readonly string[]; full: boolean; onAdd: (name: string) => void; words: BlockWords }): React.JSX.Element | null {
  const names = use(p.adds).filter((name) => !p.held.some((held) => same(held, name)));
  if (names.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="business-profile-offers">
      <p className={LABEL}>{p.words["business.profile.offers"]}</p>
      <div className="flex min-w-0 flex-wrap gap-2">
        {names.map((name) => (
          <button key={name} type="button" className="btn btn-soft btn-sm h-auto min-h-11 max-w-full" disabled={p.full} onClick={() => p.onAdd(name)}>
            <Plus size={16} strokeWidth={1.75} aria-hidden />
            <span className="min-w-0 wrap-anywhere">{name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function OfferLines(p: { lines: readonly OfferLine[]; adds: Promise<readonly string[]>; title: string; asksPrice: boolean; startOpen: boolean; words: BlockWords }): React.JSX.Element {
  const w = p.words;
  const { ids, next, add, remove } = useLines(p.startOpen && p.lines.length === 0 ? 1 : p.lines.length);
  // The names new lines opened on, by line; the last one added takes the focus.
  const [given, setGiven] = useState<Readonly<Record<number, string>>>({});
  const [last, setLast] = useState<number | null>(null);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (last !== null) list.current?.querySelector<HTMLElement>(`[name="name.${last}"]`)?.focus();
  }, [last]);
  function addNamed(name: string): void {
    setGiven({ ...given, [next]: name });
    setLast(next);
    add();
  }
  const own = ids.filter((id) => p.lines[id]?.yours !== false).length;
  return (
    <div className={BODY}>
      <ul ref={list} className="list min-w-0">
        {ids.map((id) => {
          const line = p.lines[id];
          return (
            <li key={id} className="list-row flex min-w-0 flex-col gap-2 px-0">
              <div className="flex min-w-0 items-end gap-2">
                <label className={`${FIELD} grow`}>
                  <span className={LABEL}>{w["business.offer.name"]}</span>
                  <TextField name={`name.${id}`} label={w["business.offer.name"]} value={line?.name ?? given[id]} maxLength={OWN_FACTS.LINE_CHARS} />
                </label>
                <Remove item={line?.name ?? given[id] ?? w["business.offer.name"]} onRemove={() => remove(id)} words={w} />
              </div>
              <Price id={id} line={line} asked={p.asksPrice} words={w} />
              {line === undefined ? null : <From url={line.url} yours={line.yours} words={w} />}
            </li>
          );
        })}
      </ul>
      <AddLine label={p.title} full={own >= OWN_FACTS.OFFERS ? w["business.offer.full"] : null} onAdd={add} words={w} />
      <Suspense fallback={null}>
        <AlsoOnProfile adds={p.adds} held={ids.flatMap((id) => given[id] ?? [])} full={own >= OWN_FACTS.OFFERS} onAdd={addNamed} words={w} />
      </Suspense>
      <p className={CARD_LEAD}>{w["business.undo.hint"]}</p>
    </div>
  );
}

/** A price as the form left it: absent, unchanged; `null`, back to the site's; empty, taken out. */
function priceLeft(form: FormData, id: string, line: OfferLine | undefined): string | null | undefined {
  const typed = said(form, `price.${id}`);
  if (typed !== "") return typed === line?.price ? undefined : typed;
  if (form.has(`off.${id}`)) return "";
  return form.has(`price.${id}`) && line?.ownPrice === true && line.price !== "" ? null : undefined;
}

/** Whether a new row holds a value but no name, which would be dropped while the dialog said it saved. */
const unnamed = (form: FormData, name: string, value: string, count: number): boolean =>
  [...form.keys()].some((key) => key.startsWith(`${name}.`) && Number(key.slice(name.length + 1)) >= count && said(form, key) === "" && said(form, `${value}.${key.slice(name.length + 1)}`) !== "");

function offerChanges(form: FormData, lines: readonly OfferLine[]): OfferChange[] {
  const left = [...form.keys()].filter((key) => key.startsWith("name.")).map((key) => key.slice("name.".length));
  return [
    ...lines.flatMap((line, at): OfferChange[] => (left.includes(String(at)) ? [] : [{ from: line.name, to: null }])),
    ...left.flatMap((id): OfferChange[] => {
      const line = lines[Number(id)], to = said(form, `name.${id}`), price = priceLeft(form, id, line);
      if (line === undefined ? to === "" : to === line.name && price === undefined) return [];
      return [{ from: line?.name ?? null, to, ...(price === undefined ? {} : { price }) }];
    }),
  ];
}

export function OffersDialog(p: { title: string; lead: string | null; lines: readonly OfferLine[]; adds: Promise<readonly string[]>; asksPrice: boolean; startOpen: boolean; words: BlockWords }): React.JSX.Element {
  const w = p.words;
  async function save(form: FormData): Promise<DialogAnswer> {
    if (unnamed(form, "name", "price", p.lines.length)) return { ok: false, line: w["business.offer.name.missing"] };
    const changes = offerChanges(form, p.lines);
    // A read line the customer changes becomes theirs, so it counts.
    const own = p.lines.filter((line) => !changes.some((change) => change.from === line.name) && line.yours).length + changes.filter((change) => change.to !== null).length;
    if (own > OWN_FACTS.OFFERS && changes.some((change) => change.to !== null)) return { ok: false, line: w["business.offer.full"] };
    return changes.length === 0 ? { ok: true } : fromSetting(await saveOffersAction(changes), w);
  }
  return (
    <EditDialog label={p.title} lead={p.lead} testId="business-dialog-offers" save={save} keep startOpen={p.startOpen} words={w}>
      <OfferLines startOpen={p.startOpen} lines={p.lines} adds={p.adds} title={p.title} asksPrice={p.asksPrice} words={w} />
    </EditDialog>
  );
}

interface FounderAsk {
  id: FounderQuestion;
  question: string;
  answer: string;
}

function AskLines(p: { founder: readonly FounderAsk[]; lines: readonly AskLine[]; words: BlockWords }): React.JSX.Element {
  const w = p.words;
  const { ids, add, remove } = useLines(p.lines.length);
  const answered = ids.filter((id) => p.lines[id]?.answer !== "").length;
  return (
    <div className={BODY}>
      {p.founder.map((ask) => (
        <label key={ask.id} className={FIELD}>
          <span className={LABEL}>{ask.question}</span>
          <TextField name={ask.id} label={ask.question} value={ask.answer} rows={2} maxLength={KNOWLEDGE_BASE.ANSWER_CHARS} />
        </label>
      ))}
      {ids.map((id) => {
        const line = p.lines[id];
        const answer = <TextField name={`answer.${id}`} label={w["business.asks.answer"]} value={line?.answer} rows={2} maxLength={KNOWLEDGE_BASE.ANSWER_CHARS} placeholder={w["business.asks.answer"]} />;
        return line === undefined ? (
          <div key={id} className="flex min-w-0 flex-col gap-2">
            <div className="flex min-w-0 items-end gap-2">
              <label className={`${FIELD} grow`}>
                <span className={LABEL}>{w["business.asks.question"]}</span>
                <TextField name={`question.${id}`} label={w["business.asks.question"]} maxLength={KNOWLEDGE_BASE.ITEM_CHARS} />
              </label>
              <Remove item={w["business.asks.title"]} onRemove={() => remove(id)} words={w} />
            </div>
            {answer}
          </div>
        ) : (
          <details key={id} className="collapse collapse-arrow card-border shrink-0 min-w-0 bg-base-100">
            <summary className="collapse-title min-h-11 text-sm wrap-anywhere">{line.question}</summary>
            <div className="collapse-content flex min-w-0 flex-col gap-2">
              {answer}
              <div className="flex min-w-0 items-center justify-between gap-2">
                <From url={line.url} yours={line.yours || line.answer !== ""} words={w} />
                <Remove item={line.question} onRemove={() => remove(id)} words={w} />
              </div>
            </div>
          </details>
        );
      })}
      <AddLine label={w["business.asks.title"]} full={answered >= OWN_FACTS.ANSWERS ? w["business.asks.full"] : null} onAdd={add} words={w} />
    </div>
  );
}

function askChanges(form: FormData, lines: readonly AskLine[]): AskChange[] {
  const left = [...form.keys()].filter((key) => key.startsWith("answer.")).map((key) => key.slice("answer.".length));
  return [
    ...lines.flatMap((line, at): AskChange[] => (left.includes(String(at)) ? [] : [{ question: line.question, answer: null }])),
    ...left.flatMap((id): AskChange[] => {
      const line = lines[Number(id)], answer = said(form, `answer.${id}`), question = line?.question ?? said(form, `question.${id}`);
      return question === "" || (line !== undefined && answer === line.answer) ? [] : [{ question, answer }];
    }),
  ];
}

export function AsksDialog(p: { founder: readonly FounderAsk[]; lines: readonly AskLine[]; words: BlockWords }): React.JSX.Element {
  const w = p.words;
  async function save(form: FormData): Promise<DialogAnswer> {
    if (unnamed(form, "question", "answer", p.lines.length)) return { ok: false, line: w["business.asks.question.missing"] };
    const given = new FormData(), changes = askChanges(form, p.lines);
    const answered = [...form.keys()].filter((key) => key.startsWith("answer.") && said(form, key) !== "").length;
    if (answered > OWN_FACTS.ANSWERS) return { ok: false, line: w["business.asks.full"] };
    for (const ask of p.founder) if (said(form, ask.id) !== ask.answer) given.set(ask.id, said(form, ask.id));
    return changes.length === 0 && [...given.keys()].length === 0 ? { ok: true } : fromSetting(await saveAsksAction(given, changes), w);
  }
  return (
    <EditDialog label={w["business.asks.title"]} lead={w["business.asks.lead"]} testId="business-dialog-asks" save={save} keep words={w}>
      <AskLines founder={p.founder} lines={p.lines} words={w} />
    </EditDialog>
  );
}
