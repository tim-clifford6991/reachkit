// SPEC §7 *A fact the business changed* — each change to live pages while it waits and until the next Monday check: how
// many pages and when, what changed, its stop, and closed under them every page with its old and new sentence.
import type React from "react";
import type { Example, FactRow, RivalNotice } from "@/lib/fact-changes/stop";
import Link from "next/link";
import { copy } from "@/lib/presentation/copy";
import { FactSentences, factWhen } from "./FactSentences";
import { CLOSED } from "./present";
import { StopFact } from "./StopFact";

/** A longer list scrolls inside the card from `lg`; on a phone it grows with the page. */
const LONG = 3;

function headOf(fact: FactRow, held: boolean): string {
  const { n, left } = fact, one = n === 1;
  if (fact.stands === "stopped") return copy("publish.veto.done.head");
  if (fact.stands === "dropped") return copy("publish.veto.fact.dropped");
  if (fact.stands === "left") return leftLine(left.length);
  if (fact.stands === "changed") return copy(one ? "mail.weekly.fact.done.one" : "mail.weekly.fact.done", { n });
  if (held) return copy(one ? "mail.weekly.fact.paused.one" : "mail.weekly.fact.paused", { n });
  if (fact.at === null) return copy("publish.veto.fact.action");
  return copy(one ? "publish.veto.fact.head.one" : "publish.veto.fact.head", { n, when: factWhen(fact.at, fact.zone) });
}

const leftLine = (k: number): string => copy(k === 1 ? "mail.weekly.fact.left.one" : "mail.weekly.fact.left.many", { k });

/** The head and what stands open with it; the pages start closed where there are any. */
function Row(p: { id: string; head: string; source: string | null; pages: number; children: React.ReactNode }): React.JSX.Element {
  const open = (
    <>
      <h2 id={p.id} className="text-base font-semibold break-words">{p.head}</h2>
      {p.source === null ? null : <p className="text-sm break-words text-base-content/70">{p.source}</p>}
    </>
  );
  if (p.pages === 0) return <div className="flex min-w-0 flex-col gap-1">{open}</div>;
  const scroll = p.pages > LONG ? { tabIndex: 0, role: "region", "aria-labelledby": p.id } : {};
  return (
    <details className={CLOSED.root}>
      <summary className={`${CLOSED.head} flex min-h-11 min-w-0 flex-col gap-1`}>{open}</summary>
      <div className={CLOSED.body}>
        <div className={`flex min-w-0 flex-col gap-4 text-sm ${p.pages > LONG ? "lg:max-h-[60vh] lg:overflow-y-auto" : ""}`} {...scroll}>
          {p.children}
        </div>
      </div>
    </details>
  );
}

function Page(p: { page: Example; children: React.ReactNode }): React.JSX.Element {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h3 className="min-w-0 text-sm font-semibold break-words">
        <a className="link link-primary" href={p.page.url}>{p.page.title}</a>
      </h3>
      {p.children}
    </section>
  );
}

function Fact(p: { fact: FactRow; held: boolean }): React.JSX.Element {
  const { fact } = p, { n, changed, left, stands, said } = fact, id = `fact-${fact.key}`, head = headOf(fact, p.held);
  return (
    <li className="list-row flex min-w-0 flex-col gap-3 p-4 sm:p-5" data-testid="overview-fact" data-stands={stands}>
      <Row id={id} head={head} source={stands === "dropped" ? copy("publish.veto.fact.about", { old: fact.old }) : copy(`mail.weekly.fact.${said.arm}`, said.vars)} pages={changed.length + left.length}>
        {changed.map((page) => (
          <Page key={page.draftId} page={page}>
            <FactSentences before={page.before} after={page.after} live={stands === "changed"} />
          </Page>
        ))}
        {left.length === 0 ? null : (
          <div className="flex min-w-0 flex-col gap-1">
            {stands === "left" ? null : <p>{leftLine(left.length)}</p>}
            <ul className="flex min-w-0 flex-col">
              {left.map((page) => (
                <li key={page.live} className="min-w-0 break-words">
                  <Link className="link link-primary inline-flex min-h-11 min-w-0 items-center" href={`/app/draft/${encodeURIComponent(page.live)}`}>
                    {copy("mail.weekly.fact.left.item", { search: page.title?.trim() || new URL(page.url).pathname })}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Row>
      <StopFact
        setKey={fact.key}
        headId={id}
        head={head}
        open={fact.stoppable && (p.held || stands === "waiting")}
        answer={stands === "stopped" ? copy("publish.veto.fact.done") : stands === "going" && !p.held ? copy("overview.facts.going") : null}
        words={{ action: copy("publish.veto.fact.action"), consequence: copy(n === 1 ? "publish.veto.fact.consequence.one" : "publish.veto.fact.consequence", { n }), refused: copy("overview.facts.refused") }}
      />
    </li>
  );
}

/** `held` where nothing can publish now, so no time is said. With no change to tell there is no card. */
export function FactsCard(p: { facts: readonly FactRow[]; rival: RivalNotice | null; held: boolean }): React.JSX.Element | null {
  const { facts, rival } = p;
  if (facts.length === 0 && rival === null) return null;
  const removed = rival?.changed.filter((page) => page.before !== "") ?? [];
  return (
    <section className="card card-border min-w-0 bg-base-100" data-testid="overview-facts">
      <ul className="list min-w-0">
        {facts.map((fact) => <Fact key={fact.key} fact={fact} held={p.held} />)}
        {rival === null ? null : (
          <li className="list-row flex min-w-0 flex-col gap-3 p-4 sm:p-5" data-testid="overview-fact-rival">
            <Row id="fact-rival" head={copy(rival.n === 1 ? "mail.weekly.fact.rival.done.one" : "mail.weekly.fact.rival.done", { n: rival.n })} source={null} pages={removed.length}>
              {removed.map((page) => (
                <p key={page.draftId} className="min-w-0 break-words">{copy("mail.weekly.fact.rival.example", { title: page.title, before: page.before })}</p>
              ))}
            </Row>
          </li>
        )}
      </ul>
    </section>
  );
}
