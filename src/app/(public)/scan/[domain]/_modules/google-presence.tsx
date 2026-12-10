// SPEC §2 — Google, under the competitor table: the biggest search and who is first on it, and closed beneath it the searches the
// customer is missing. Rivals are context, never alarms; no market total is summed here (owner, 2026-09-03).
import type React from "react";
import { Search } from "lucide-react";
import { copy } from "@/lib/presentation/copy";
import type { PresenceSection } from "@/lib/scan/report";
import { presenceFigureOf } from "@/lib/scan/sections";
import type { CanonicalDomain } from "@/lib/scan/domain";
import type { RetryPart } from "@/lib/scan/retry";
import { LinkSummary } from "../_address/link-summary";
import { MonoIn, Num, SLOT } from "../_address/measured";
import { RetryPartControl } from "../_address/retry-part";
import { retryPartWords } from "../_address/words";

/** This part's retry, bound rather than inline — see `ai-answers.tsx` for why the sweep requires it. */
const PRESENCE_PART: RetryPart = "presence";

/** A column head, repeated beside its value in the stacked shape and hidden
 *  from `sm` where the real head row takes over (#956). It writes no
 *  sentence of its own — the caller passes the same `presence.absent-from.
 *  column.*` key the `<th>` above it uses. */
function Label(p: { children: React.ReactNode }): React.JSX.Element {
  return <span className="text-base-content/70 text-xs sm:hidden">{p.children}</span>;
}

/** A count as the report writes a volume: grouped, in its one locale. */
function volumeOf(n: number): string {
  return n.toLocaleString("en-US");
}

/** Where the sentence's competitor sits; the search takes `SLOT`. */
const HOLDER = "\u0001";

/** The biggest search, its volume, and who is first on it, where stored. The
 *  search is mono; the competitor is a domain, mono and broken anywhere so it
 *  never splits at its hyphen in the UI face. */
function MostSearched(p: { most: NonNullable<PresenceSection["mostSearched"]>; you: string }): React.JSX.Element {
  const slots = { search: SLOT, volume: volumeOf(p.most.volume) };
  const holder = p.most.topHolder === p.you ? null : p.most.topHolder;
  const none = p.most.topHolder === p.you ? "report.google.most.you" : "report.google.most.none";
  const [sentence = "", after = ""] = (holder === null ? copy(none, slots) : copy("report.google.most", { ...slots, holder: HOLDER })).split(HOLDER);
  return (
    <p className="bg-base-200 rounded-box flex grow-0 items-start gap-2.5 px-3.5 py-3 text-sm" data-testid="presence-most-searched">
      <Search aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} />
      <span className="min-w-0">
        <MonoIn sentence={sentence} value={p.most.keyword} />
        {holder === null ? null : (
          <>
            <span className="font-mono break-all" data-testid="presence-most-holder">{holder}</span>
            {p.most.topHolderSource === true ? <> <SourceBadge /></> : null}
            {after}
          </>
        )}
      </span>
    </p>
  );
}

/** A directory or publication first on a search: named, and never called a competitor. */
function SourceBadge(): React.JSX.Element {
  return <span className="badge badge-ghost badge-sm">{copy("presence.holder.source")}</span>;
}

export function GooglePresenceDetail(p: { section: PresenceSection }): React.JSX.Element {
  const { section } = p;
  if (presenceFigureOf(section) === null) return <p className="text-base-content/70 min-w-0 text-sm">{copy("report.presence.unmeasured")}</p>;
  const absentTitle = copy("presence.absent-from.title");

  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="presence">
      {section.framing === "suppressed_no_rivals" ? <p className="text-sm">{copy("presence.no-rivals")}</p> : null}
      {section.mostSearched === undefined ? null : <MostSearched most={section.mostSearched} you={section.you.domain} />}
      {/* SPEC §2 (owner, 2026-10-07, issue 1328): the searches open from their own name. */}
      <details className="group border-base-300 border-t pt-2" data-testid="presence-absent-from">
        <LinkSummary>
          {absentTitle}
          <span className="text-base-content/70 font-normal">
            <Num>{String(section.absentFrom.length)}</Num>
          </span>
        </LinkSummary>
        <div className="hidden min-w-0 pt-2 group-open:block">
          {/* **One table, two shapes (#956).** From `sm` it is the three-column
              table it has always been, in the wrap that lets a wide row scroll.
              Below `sm` there is no scroller at all — a column pushed off the
              right edge of one is a column a phone reader never sees, and this
              is the first screen a prospect meets, most often on a phone. The
              row falls instead: the search on its own line, then the volume and
              the holder each on a line of their own, labelled by the column
              head that would have named them. That is #952's shape for the AI
              answers grid, and `docs/DESIGN.md`'s 2026-09-20 rule read for a
              table — "a bar gets its own full-width line under its label".

              **No second DOM.** The head row is `hidden sm:table-header-group`
              and each in-cell label is `sm:hidden`, so every string is written
              once and only one of the two is ever on screen.

              **The cells are subgrid, never `display: contents`** (#952's own
              finding): a `contents` element generates no box, so
              `getBoundingClientRect()` reports it at 0×0 and every value
              inside measures as escaping its parent. A `col-span-2` subgrid
              cell has a real box and still sits in the row's own two columns.

              **Why the holder gets a line and not half of one.** It is a
              domain — one unbreakable token in the mono face, which #256 fixed
              in place by taking `break-words` off `.num`. Sharing a line with
              the volume leaves it about 150px, which is where a fixture domain
              already sits, so it would clamp; and a clamped value in the mono
              face outside a scroller is what `checkNoClippingOrTruncation`
              calls a clipped value, correctly. A full-width line is the box
              changing instead, which is the rule.

              **It keeps #947's tab stop, and keeps it at every width.** From
              `sm` this wrap can still scroll, and a pane that scrolls with no
              way into it from a keyboard is #947's defect returning. An
              attribute cannot be given a breakpoint, so the tab stop stands
              below `sm` too, where the wrap no longer scrolls — and what it
              costs there is one stop on a *named* landmark, which announces
              "5 biggest searches you're absent from" rather than nothing. That
              is the cheaper of the two errors available.

              No market-total footnote follows (owner, 2026-09-03). */}
          <div
            className="min-w-0 sm:overflow-x-auto"
            tabIndex={0}
            role="region"
            aria-label={absentTitle}
          >
            <table className="table table-zebra table-sm">
              <thead className="hidden sm:table-header-group text-base-content/70">
                <tr>
                  <th className="whitespace-normal">{copy("presence.absent-from.column.search")}</th>
                  <th className="whitespace-normal">{copy("presence.absent-from.column.volume")}</th>
                  <th className="whitespace-normal">{copy("presence.absent-from.column.holder")}</th>
                </tr>
              </thead>
              <tbody>
                {section.absentFrom.length === 0 ? (
                  <tr className="grid grid-cols-[auto_minmax(0,1fr)] sm:table-row">
                    <td className="col-span-2 sm:table-cell" colSpan={3}>
                      {copy("presence.absent-from.empty")}
                    </td>
                  </tr>
                ) : (
                  section.absentFrom.map((row, i) => (
                    <tr
                      key={`${i}-${row.keyword}`}
                      className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 sm:table-row"
                    >
                      <td className="col-span-2 max-sm:border-0 max-sm:pb-1 sm:table-cell">
                        <Num phrase>{row.keyword}</Num>
                      </td>
                      <td className="col-span-2 grid grid-cols-subgrid items-baseline max-sm:border-0 max-sm:py-0 sm:table-cell">
                        <Label>{copy("presence.absent-from.column.volume")}</Label>
                        <Num>{volumeOf(row.volume)}</Num>
                      </td>
                      <td className="col-span-2 grid grid-cols-subgrid items-baseline max-sm:border-0 max-sm:pt-0 max-sm:pb-2 sm:table-cell">
                        <Label>{copy("presence.absent-from.column.holder")}</Label>
                        {row.topHolder === null ? (
                          <span className="min-w-0">{copy("place.report.first-page.rival")}</span>
                        ) : row.topHolderSource === true ? (
                          <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
                            <Num clamp={row.topHolder}>{row.topHolder}</Num>
                            <SourceBadge />
                          </span>
                        ) : (
                          <Num clamp={row.topHolder}>{row.topHolder}</Num>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </details>
    </div>
  );
}

/** REQ-004 c10/c11: named as absent in one written line; the rest of the report stays usable. */
export function GooglePresenceAbsent(p: { cutOff?: boolean; domain?: CanonicalDomain } = {}): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col items-start gap-3">
      <p className="text-sm">{copy("presence.absent")}</p>
      {/* Issue 715: the same control the AI part draws; both are counted over the same SERPs, so the missing part is that stage's. */}
      {p.cutOff === true && p.domain !== undefined ? <RetryPartControl domain={p.domain} part={PRESENCE_PART} words={retryPartWords()} /> : null}
    </div>
  );
}
