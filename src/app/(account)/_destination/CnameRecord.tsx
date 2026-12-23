// SPEC §5 — the one CNAME a founder creates for the hosted blog, and the
// steps to create it, as both screens that show it render it: `/setup`,
// under the label the founder chooses, and Settings, where a destination
// still waiting for DNS shows it again (issue 754).
//
// One block, so the two screens cannot drift: the record is `dnsRecordFor()`'s
// and the words are the registry's.
//
// **A guide the founder can follow** (issue 856; owner 2026-09-17). Where
// the record is added is looked up from the domain's nameservers (issue
// 760), and that answer chooses the steps: numbered steps in that
// provider's words, the record as rows in that provider's field labels
// with a copy button per value, a link to the provider's DNS page where it
// has one, and — on Cloudflare only — the one proxy instruction. The Name
// row says exactly what goes in the name field: the host less its zone.
//
// **The record never waits for the lookup.** The block renders with the
// generic steps and the static line, and the answer replaces them when it
// arrives; a lookup that throws or hangs leaves them on screen.
//
// daisyUI in place — `steps`, `list`, `badge`, `btn`, `alert`, `link` —
// and lucide glyphs; no wrapper. It holds buttons and a link, so it is
// never drawn inside a button.
"use client";

import type React from "react";
import { useEffect, useId, useState, useTransition } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { fill } from "@/lib/presentation/copy/fill";
import type { DnsRecord } from "@/lib/publish/setup/cards";
import type { HostnameState } from "@/lib/publish/destinations/hosted/hostname";
import type { DnsWhere } from "@/lib/publish/destinations/hosted/dns-provider";
import { guideView } from "@/lib/publish/destinations/hosted/dns-guide";
import { whereDnsIs, type DnsWhereAnswer } from "./dns-actions";
import { sendToWebPerson, type WebPersonSend } from "./web-person-actions";
import type { CopyValueWords, DestinationWords } from "./words";

const QUIET = "text-sm text-base-content/70";
const UNKNOWN: DnsWhere = { kind: "unknown" };

/** The site address a record sits under: its name less the label.
 *  `hostFor` composes every record name as `<label>.<address>`, and a label
 *  holds no dot. */
function addressOf(name: string): string {
  return name.slice(name.indexOf(".") + 1);
}

export function CnameRecord(p: {
  record: DnsRecord;
  /** The domain list's word for the host, where a "check connection" press
   *  on `/setup` has just asked it (#757). Absent is "waiting for DNS" — the
   *  word a record nobody has checked is shown under; `null` draws no word,
   *  for a host once live that is broken now. */
  state?: HostnameState | null;
  words: DestinationWords;
}): React.JSX.Element {
  const w = p.words;
  const live = p.state === "live";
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
  const view = guideView({ record: p.record, where: found?.where ?? UNKNOWN, zone: found?.zone ?? address });
  const provider = found?.where.kind === "provider" ? found.where.provider : "";

  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="dns-guide" data-guide={view.id}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`${QUIET} min-w-0`} data-testid="dns-where" data-where={found?.where.kind ?? "unknown"}>
          {fill(w[view.where.key], view.where.vars)}
        </span>
        {p.state === null ? null : <span
          className={live ? "badge badge-success badge-soft" : "badge badge-warning badge-soft"}
          data-testid="dns-state"
        >
          {w[live ? "settings.destination.hostname.live" : "settings.destination.hostname.waiting"]}
        </span>}
      </div>

      <ol className="steps steps-vertical text-sm" data-testid="dns-steps">
        {view.steps.map((step) => (
          <li key={step.key} className="step step-primary text-left" data-testid="dns-step">
            {fill(w[step.key], step.vars)}
          </li>
        ))}
      </ol>

      {/* Rows, never a table: the per-site value wraps and never scrolls sideways. */}
      <ul className="list rounded-box bg-base-200 min-w-0" data-testid="dns-record" data-host={p.record.name}>
        {view.rows.map((row) => {
          const text = "word" in row ? w[row.word] : row.text;
          return (
            <li key={row.label} className="list-row min-w-0 max-sm:flex flex-col items-stretch gap-1 sm:flex-row sm:items-center" data-testid="dns-field">
              <span className="text-sm font-semibold sm:w-20 sm:shrink-0" data-testid="dns-field-label">
                {w[row.label]}
              </span>
              <span className="flex min-w-0 grow items-center justify-between gap-2">
                <span
                  className={"word" in row ? "min-w-0 text-sm wrap-anywhere" : "min-w-0 font-mono text-sm break-all"}
                  {...("word" in row ? {} : { "data-testid": `dns-${row.from === "target" ? "value" : row.from}` })}
                >
                  {text}
                </span>
                <CopyValue text={text} field={w[row.label]} className="btn btn-ghost btn-square size-11 shrink-0 lg:size-8" words={w} />
              </span>
            </li>
          );
        })}
      </ul>

      <span className={QUIET} data-testid="dns-full-name">
        {fill(w["setup.destination.guide.full-name"], { host: p.record.name })}
      </span>

      {view.proxy ? (
        <div role="note" className="alert alert-warning alert-soft text-sm" data-testid="dns-proxy">
          {w["setup.destination.dnsProxy"]}
        </div>
      ) : null}

      {view.link === null ? null : (
        <a
          className="link link-primary inline-flex items-center gap-1 self-start text-sm"
          href={view.link}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="dns-link"
        >
          {fill(w["setup.destination.guide.open"], { provider })}
          <ExternalLink aria-hidden size={16} strokeWidth={1.75} />
        </a>
      )}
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
  /** Runs before the send; `false` sends nothing. Setup saves its last step here, so no mail names an unsaved address. */
  prepare?: () => Promise<boolean>;
  words: DestinationWords;
}): React.JSX.Element {
  const w = p.words;
  const id = useId();
  const [to, setTo] = useState("");
  const [busy, startSending] = useTransition();
  const [answer, setAnswer] = useState<WebPersonSend | null>(null);
  const key = answer === null ? null : SEND_ANSWER[answer.outcome === "refused" ? answer.because : answer.outcome];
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
