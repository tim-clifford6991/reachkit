// SPEC §5 — the one CNAME a founder creates for the hosted blog, as setup, Overview and Settings draw it: where to add
// it, that nothing else changes, the values to copy, how long it takes, and the steps behind one press.
//
// One block, so the screens cannot drift: the record is `dnsRecordFor()`'s and the words are the registry's.
//
// **The company is looked up** from the domain's nameservers, and that answer names it, links to it and chooses the
// field labels and the steps. **The record never waits for the lookup**: until it answers, and where it names no company
// we know, the block says "where you manage {domain}" with the generic steps.
"use client";

import type React from "react";
import { useEffect, useId, useState, useTransition } from "react";
import { Check, ChevronDown, Copy, ExternalLink } from "lucide-react";
import { fill } from "@/lib/presentation/copy/fill";
import type { DnsRecord } from "@/lib/publish/setup/cards";
import type { HostnameState } from "@/lib/publish/destinations/hosted/hostname";
import type { DnsWhere } from "@/lib/publish/destinations/hosted/dns-provider";
import { guideView } from "@/lib/publish/destinations/hosted/dns-guide";
import { whereDnsIs, type DnsWhereAnswer } from "./dns-actions";
import { sendToWebPerson, type WebPersonSend } from "./web-person-actions";
import type { CopyValueWords, DestinationWords } from "./words";

const QUIET = "text-sm text-base-content/70";
const ROW = "grid min-h-14 min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 border-t border-base-300 py-1.5 sm:grid-cols-[6rem_minmax(0,1fr)_auto]";
const COPY_BUTTON = "btn btn-ghost btn-sm min-h-11 shrink-0 text-primary";
const ICON = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;
const UNKNOWN: DnsWhere = { kind: "unknown" };

/** The site address a record sits under: its name less the label.
 *  `hostFor` composes every record name as `<label>.<address>`, and a label
 *  holds no dot. */
function addressOf(name: string): string {
  return name.slice(name.indexOf(".") + 1);
}

export function CnameRecord(p: {
  record: DnsRecord;
  /** The domain list's word for the host. Absent is "waiting for DNS"; `null` is a host once live that is broken now. */
  state?: HostnameState | null;
  /** The record is already there (`recordAdded`), so the block says to check it. */
  added?: boolean;
  /** The label's own field, where the founder still chooses it: the address is not saved yet, so nothing checks it. */
  name?: React.ReactNode;
  /** The heading's level under the screen's own. */
  level?: 2 | 3;
  words: DestinationWords;
}): React.JSX.Element {
  const w = p.words;
  const Heading = `h${p.level ?? 3}` as const;
  const live = p.state === "live";
  const waiting = !live && p.state !== null;
  const address = addressOf(p.record.name);
  const [answer, setAnswer] = useState<{ address: string; found: DnsWhereAnswer } | null>(null);

  // Asked once per address, not once per label typed.
  useEffect(() => {
    let current = true;
    void whereDnsIs({ domain: address })
      .catch((): DnsWhereAnswer => ({ where: UNKNOWN, zone: null }))
      .then((found) => {
        if (current) setAnswer({ address, found });
      });
    return () => {
      current = false;
    };
  }, [address]);

  // An answer about another address is no answer about this one.
  const found = answer !== null && answer.address === address ? answer.found : null;
  // Until the zone is known, the address is the zone: a site address is
  // almost always a registrable domain.
  const view = guideView({ record: p.record, where: found?.where ?? UNKNOWN, zone: found?.zone ?? address, added: p.added === true });

  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="dns-guide" data-guide={view.id}>
      {live ? null : (
        <div className="grid min-w-0 gap-1">
          <Heading className="text-(length:--t-body) font-bold wrap-anywhere" data-testid="dns-where">
            {fill(w[view.title.key], view.title.vars)}
          </Heading>
          {view.link === null ? null : (
            <a className="link link-primary inline-flex min-h-11 items-center gap-1 self-start text-sm" href={view.link} target="_blank" rel="noopener noreferrer" data-testid="dns-link">
              {fill(w["setup.destination.guide.open"], view.title.vars)}
              <ExternalLink {...ICON} />
            </a>
          )}
          {waiting && view.edit === null ? <p className={`${QUIET} wrap-anywhere`} data-testid="dns-safe">{fill(w["setup.connect.safe"], { host: p.record.name })}</p> : null}
        </div>
      )}

      {/* Rows, never a table: the per-site value wraps and never scrolls sideways. */}
      <div data-testid="dns-record" data-host={p.record.name}>
        {view.rows.map((row) => {
          const label = w[row.label];
          if ("word" in row) {
            return (
              <div key={row.label} className={ROW} data-testid="dns-field">
                <span className={`max-sm:col-span-2 ${QUIET}`}>{label}</span>
                <span className="min-w-0 text-sm wrap-anywhere">{w[row.word]}</span>
              </div>
            );
          }
          const own = row.from === "name" ? (p.name ?? null) : null;
          return (
            <div key={row.label} className={ROW} data-testid="dns-field">
              <span className={`max-sm:col-span-2 ${QUIET}`}>{label}</span>
              <span className="grid min-w-0 gap-1">
                {own}
                {/* Beside its field only where the company's name field takes more than the label. */}
                {own !== null && !row.text.includes(".") ? null : (
                  <span className="min-w-0 font-mono text-sm break-all" data-testid={`dns-${row.from === "target" ? "value" : row.from}`}>
                    {row.text}
                  </span>
                )}
              </span>
              <CopyValue text={row.text} field={label} name={fill(w["setup.connect.record.copy"], { field: label })} className={COPY_BUTTON} words={w} />
            </div>
          );
        })}
      </div>

      {view.proxy && !live ? (
        <div role="note" className="alert alert-warning alert-soft text-sm" data-testid="dns-proxy">
          {w["setup.destination.dnsProxy"]}
        </div>
      ) : null}

      {/* daisyUI `collapse`, so a closed section lays out nothing that could escape it. */}
      <details className="group collapse min-w-0 rounded-none border-t border-base-300" data-testid="dns-steps">
        <summary className="collapse-title flex min-h-11 items-center gap-2 p-0 text-sm font-semibold text-primary">
          <ChevronDown {...ICON} className="transition-transform group-open:rotate-180" />
          {w["setup.connect.steps"]}
        </summary>
        <div className="collapse-content grid min-w-0 gap-2 p-0 pb-2 text-sm">
          {view.edit === null ? null : <p className="wrap-anywhere" data-testid="dns-edit">{fill(w[view.edit.key], view.edit.vars)}</p>}
          <ol className="steps steps-vertical">
            {view.steps.map((step) => (
              <li key={step.key} className="step step-primary text-left" data-testid="dns-step">
                {fill(w[step.key], step.vars)}
              </li>
            ))}
          </ol>
          <span className={`${QUIET} wrap-anywhere`} data-testid="dns-full-name">
            {fill(w["setup.destination.guide.full-name"], { host: p.record.name })}
          </span>
        </div>
      </details>

      {waiting ? (
        <div className="grid gap-1 text-sm" data-testid="dns-wait">
          <p>{w["setup.connect.wait"]}</p>
          {p.name == null ? <p>{w["setup.connect.wait.close"]}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

type Said = Exclude<WebPersonSend["outcome"], "refused"> | Extract<WebPersonSend, { outcome: "refused" }>["because"];
const SEND_ANSWER = {
  sent: "setup.connect.send.sent",
  not_an_address: "setup.connect.send.invalid",
  limited: "setup.connect.send.limited",
  no_host: "setup.connect.send.failed",
  failed: "setup.connect.send.failed",
} as const satisfies Record<Said, keyof DestinationWords>;

/** One address and one press: the steps above go to whoever runs the address, and their reply comes to the buyer. */
export function SendSteps(p: {
  host: string;
  /** The address was live before, so no connected mail follows. */
  again?: boolean;
  /** Runs before the send; `false` sends nothing. Setup saves its last step here, so no mail names an unsaved address. */
  prepare?: () => Promise<boolean>;
  words: DestinationWords;
}): React.JSX.Element {
  const w = p.words;
  const id = useId();
  const [to, setTo] = useState("");
  const [busy, startSending] = useTransition();
  const [answer, setAnswer] = useState<WebPersonSend | null>(null);
  const said = answer === null ? null : SEND_ANSWER[answer.outcome === "refused" ? answer.because : answer.outcome];
  const key = said === "setup.connect.send.sent" && p.again === true ? "setup.connect.send.sent.again" : said;
  return (
    <form
      className="grid w-full max-w-md min-w-0 gap-2"
      data-testid="web-person"
      onSubmit={(event) => {
        event.preventDefault();
        setAnswer(null);
        startSending(async () => {
          if (p.prepare !== undefined && !(await p.prepare())) return;
          const sent = await sendToWebPerson({ host: p.host, to }).catch((): WebPersonSend => ({ outcome: "failed" }));
          setAnswer(sent);
          if (sent.outcome === "sent") setTo("");
        });
      }}
    >
      <label htmlFor={id} className="text-sm font-semibold">
        {w["setup.connect.send.label"]}
      </label>
      <div className="join w-full min-w-0">
        <input
          id={id}
          type="email"
          required
          className="input join-item h-11 min-w-0 grow"
          value={to}
          onChange={(event) => setTo(event.target.value)}
        />
        <button type="submit" className="btn btn-soft btn-primary join-item h-11" disabled={busy} data-testid="web-person-send">
          {busy ? <span className="loading loading-spinner loading-xs" aria-hidden /> : null}
          {w["setup.connect.send.action"]}
        </button>
      </div>
      {key === null ? null : (
        <p role="status" className={answer?.outcome === "sent" ? "text-sm text-success" : "text-sm text-error"}>
          {w[key]}
        </p>
      )}
    </form>
  );
}

/** How long a copy button reads "Copied". */
const COPIED_MS = 2000;

/** One value's copy button, 44px: the lucide glyph turns to a tick once the
 *  clipboard has it, and a screen reader hears which `field` was copied. A
 *  browser that refuses the clipboard leaves the value on screen to select by
 *  hand. With a `name` it shows its word beside the glyph. */
export function CopyValue(p: { text: string; field: string; name?: string; className?: string; words: CopyValueWords }): React.JSX.Element {
  const w = p.words;
  const [copied, setCopied] = useState(false);
  const label = w[copied ? "setup.destination.guide.copied" : "setup.destination.guide.copy"];
  const named = p.name !== undefined;
  const heard = fill(w["setup.connect.copied.sr"], { field: p.field });
  return (
    <button
      type="button"
      className={p.className ?? (named ? "btn btn-ghost btn-sm h-11" : "btn btn-ghost btn-square h-11 w-11")}
      aria-label={copied ? heard : (p.name ?? label)}
      title={label}
      data-testid="dns-copy"
      onClick={() => {
        void navigator.clipboard
          ?.writeText(p.text)
          .then(() => {
            setCopied(true);
            // The word goes back after a beat, so a second copy is announced again.
            setTimeout(() => setCopied(false), COPIED_MS);
          })
          .catch(() => undefined);
      }}
    >
      {copied ? <Check aria-hidden size={16} strokeWidth={1.75} /> : <Copy aria-hidden size={16} strokeWidth={1.75} />}
      {named ? label : null}
      <span role="status" className="sr-only">
        {copied ? heard : ""}
      </span>
    </button>
  );
}
