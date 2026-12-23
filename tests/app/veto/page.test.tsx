// UI-SPEC S6 — /veto/{token}: two arms, and a write that needs an act.
//
// The component is called directly and its returned element tree is
// inspected, the same direct-call convention `tests/app/opt-out/page.test.tsx`
// uses — no DOM, so this suite runs in the `node` project beside the rest of
// `tests/app/**`.
//
// **What changed with #371, and what this file now holds.** The page used to
// redeem on arrival: one GET, one transition, one line. The approved set
// draws an *ask* and a *done*, so arriving reads and pressing stops — and
// that is a correctness property, not only a fidelity one. A GET that writes
// is a page a mail scanner or a link preview can stop for the customer
// without a person seeing it. The first describe below is that property,
// asserted as itself.
//
// The redemption and the read are `tests/publish/publishable/veto.test.ts`'s
// and are not re-tested here: this suite asserts which seam the surface
// reaches on which request, and which arm it renders for which answer.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type React from "react";
import { applyEnvFixture } from "../../mail/env-fixture";
import type { PreviewResult, RedeemResult, VetoPreview } from "../../../src/lib/publish/publishable/veto";

applyEnvFixture();

/**
 * The two seams' answers for the test about to run, and what each was asked.
 *
 * Plain functions rather than `vi.fn`s: one of the cases below is a read that
 * *rejects*, and vitest's own tracking of a mock's settled results drops its
 * handler on the rejected promise when the mock is cleared between tests —
 * surfacing as an unhandled rejection against a test that passed. The record
 * this file needs is three arrays.
 */
/** A live token, bound to a page that publishes at 07:00 on a Tuesday in
 *  the zone the customer set. The instant is 05:00 UTC and the zone is
 *  `Europe/Berlin`, deliberately: an eyebrow that read the instant instead
 *  of applying the zone would say `05:00` and this fixture would catch it. */
const LIVE_PREVIEW: VetoPreview = {
  draftId: "draft-2026-09-15",
  title: "How to choose onboarding software",
  query: "best onboarding tools",
  volume: 2400,
  domain: "example.com",
  excerpt: "Choosing onboarding software comes down to three questions, and the first one is who has to use it…",
  publishes: { at: new Date("2026-09-15T05:00:00.000Z"), timeZone: "Europe/Berlin" },
  reason: { points: 5, parts: [{ part: "fit", n: 3 }, { part: "ai_gap", n: 2 }], rule: null },
  unconnected: false,
  // 06:00 in Berlin, the morning it goes live.
  mailedAt: new Date("2026-09-15T04:00:00.000Z"),
};

const LIVE: PreviewResult = { ok: true, preview: LIVE_PREVIEW };

let previewAnswer: (token: string) => Promise<PreviewResult> = async () => LIVE;
let redeemAnswer: (token: string) => Promise<RedeemResult> = async () => ({
  ok: true,
  draftId: "draft-2026-09-15",
});
const previewed: string[] = [];
const redeemed: string[] = [];
const redirected: string[] = [];

vi.mock("@/lib/publish/publishable", () => ({
  previewVetoLink: (token: string) => {
    previewed.push(token);
    return previewAnswer(token);
  },
  redeemVetoLink: (token: string) => {
    redeemed.push(token);
    return redeemAnswer(token);
  },
  vetoLinkPath: (token: string) => `/veto/${token}`,
}));

/** The form-status hook's seam: what `useFormStatus` reports for the render about to run. */
const formStatus = { pending: false };
vi.mock("react-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-dom")>()),
  useFormStatus: () => ({ pending: formStatus.pending, data: null, method: null, action: null }),
}));

vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    redirected.push(to);
    // Next's own `redirect` throws to unwind the render; this stand-in does
    // the same, so a caller that kept working after redirecting fails here.
    throw new Error("NEXT_REDIRECT");
  },
}));

const VetoPage = (await import("../../../src/app/(public)/veto/[token]/page")).default;
const { COPY } = await import("../../../src/lib/presentation/copy");

interface Node {
  type: unknown;
  props: Record<string, unknown>;
}

/**
 * Every element in a returned tree, flattened.
 *
 * The page's own two arms — `Ask` and `Told` — are expanded by calling them,
 * because a server component that is not called renders nothing to inspect
 * and this suite is about what they render. Nothing else is expanded: the
 * registered components are `tests/ui/**`'s to render, and descending into
 * them here would make every assertion about a `Btn` an assertion about
 * daisyUI's markup instead.
 */
const OWN_ARMS = new Set(["Ask", "Told", "StopButton"]);

function nodes(element: React.ReactNode): Node[] {
  if (element === null || typeof element !== "object") return [];
  const node = element as unknown as Node;
  const name = (node.type as { name?: string })?.name;
  const expanded =
    typeof node.type === "function" && name !== undefined && OWN_ARMS.has(name)
      ? nodes((node.type as (p: Record<string, unknown>) => React.ReactNode)(node.props))
      : [];
  const children = (node.props?.children ?? null) as React.ReactNode;
  const list = Array.isArray(children) ? children : [children];
  return [node, ...expanded, ...list.flatMap((child) => nodes(child))];
}

/**
 * Every string a reader would see, joined.
 *
 * Only *intrinsic* elements — the ones whose type is a tag name — because
 * those are what reach the document. A component's props are arguments, not
 * text: `<Ask token={…} it={…}>` carries the token and the draft's id, and
 * counting those as rendered would make "the token is never echoed" pass or
 * fail on how the page happens to be factored rather than on what it shows.
 */
function text(tree: React.ReactNode): string {
  // **The string-valued props, not the props object.** `JSON.stringify`
  // over the whole object throws "Converting circular structure to JSON"
  // the moment an intrinsic element carries a *component* among its
  // children — React's dev-mode elements hold owner references — which is
  // what the ask arm's do-nothing line does since #937 put a `<Link>`
  // inside its paragraph. Collecting the strings is what this helper was
  // ever for, and it cannot be defeated by how the tree is nested.
  const out: string[] = [];
  const visit = (value: unknown): void => {
    if (typeof value === "string" || typeof value === "number") {
      out.push(String(value));
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
    }
  };
  for (const node of nodes(tree)) {
    if (typeof node.type !== "string") continue;
    for (const [name, value] of Object.entries(node.props ?? {})) {
      if (name === "children") visit(value);
      else visit(value);
    }
  }
  return JSON.stringify(out);
}

/** The class list an intrinsic element carries. */
function classOf(node: Node): string {
  return String(node.props.className ?? "");
}

/** The one written line the `Told` arm draws under its head. */
function toldLine(tree: React.ReactNode): string {
  const paragraph = nodes(tree).find((node) => node.props?.["data-testid"] === "veto-message");
  return String(paragraph?.props.children ?? "");
}

/** The left half's lead: the uppercase line that opens it. */
function eyebrowOf(tree: React.ReactNode): string | undefined {
  // The element is `p` or `h1` depending on whether a draft title follows
  // it (#328) — what this helper is asking is "what does this card say
  // first", which is the line, not its tag.
  const head = nodes(tree).find(
    (node) => (node.type === "p" || node.type === "h1") && classOf(node).includes("uppercase")
  );
  if (head === undefined) return undefined;
  const children = head.props.children;
  const list = Array.isArray(children) ? children : [children];
  return list.find((child): child is string => typeof child === "string");
}

/** The heading an element of this type carries, as text. */
function headingsOf(tree: React.ReactNode, type: "h1" | "h2" | "h3"): string[] {
  return nodes(tree)
    .filter((node) => node.type === type)
    .map((node) => String(node.props.children));
}

/** The node carrying this test id. */
function byTestId(tree: React.ReactNode, id: string): Node | undefined {
  return nodes(tree).find((node) => node.props?.["data-testid"] === id);
}

/** Every `<button>` the page draws. */
function buttonsOf(tree: React.ReactNode): Node[] {
  return nodes(tree).filter((node) => node.type === "button");
}

/** Every link the page draws, intrinsic or `next/link`. */
function linksOf(tree: React.ReactNode): Node[] {
  return nodes(tree).filter((node) => typeof node.props?.href === "string");
}

async function ask(query: Record<string, string> = {}): Promise<React.ReactNode> {
  return VetoPage({ params: { token: "a-token" }, searchParams: query });
}

beforeEach(() => {
  formStatus.pending = false;
  previewed.length = 0;
  redeemed.length = 0;
  redirected.length = 0;
  previewAnswer = async () => LIVE;
  redeemAnswer = async () => ({ ok: true, draftId: "draft-2026-09-15" });
});

describe("issue #371 — arriving reads, and only pressing stops", () => {
  it("a GET redeems nothing: the page reads the token and leaves it spendable", async () => {
    await ask();
    expect(previewed).toEqual(["a-token"]);
    expect(redeemed, "arriving must not spend the token").toEqual([]);
  });

  it("the stop control is a form action, so the write is behind a POST", async () => {
    const forms = nodes(await ask()).filter((node) => node.type === "form");
    expect(forms).toHaveLength(1);
    expect(typeof forms[0]?.props.action, "the form posts to a server action").toBe("function");
  });

  it("pressing it redeems once, then sends the reader back to the same link", async () => {
    const forms = nodes(await ask()).filter((node) => node.type === "form");
    const action = forms[0]?.props.action as () => Promise<void>;
    await expect(action()).rejects.toThrow("NEXT_REDIRECT");
    expect(redeemed).toEqual(["a-token"]);
    expect(redirected).toEqual(["/veto/a-token?done=1"]);
  });
});
describe("a stop the store did not make is never told as one", () => {
  it.each([
    ["expired", "publish.veto.closed.head"],
    ["not_in_review", "publish.veto.closed.head"],
    ["unknown", "publish.veto.unknown.head"],
  ] as const)("a %s link says nothing was stopped, and offers the way to the plan", async (reason, head) => {
    previewAnswer = async () => ({ ok: false, reason });
    const tree = await ask();
    expect(headingsOf(tree, "h1")).toEqual([COPY[head]]);
    expect(headingsOf(tree, "h1")).not.toContain(COPY["publish.veto.done.head"]);
    expect(linksOf(tree)).toHaveLength(1);
  });

  it("`?done=1` against a live link is the failed arm: not stopped yet, and Stop offered again", async () => {
    // The marker is not a claim on its own: the done arm needs the store to
    // agree. Without this, anyone could be told their page was stopped.
    const tree = await ask({ done: "1" });
    expect(text(buttonsOf(tree)[0] as unknown as React.ReactNode)).toContain(COPY["publish.veto.ask.action"]);
    expect(redeemed).toEqual([]);
    expect(headingsOf(tree, "h2")).toContain(COPY["publish.veto.failed.head"]);
    expect(text(tree)).toContain(COPY["publish.veto.failed"]);
    expect(text(tree)).toContain("Still goes live Tue 15 Sep, 7:00 AM, unless stopped.");
    // The moment is stated once, by that line: no eyebrow and no window repeat it.
    expect(eyebrowOf(tree)).toBeUndefined();
    expect(byTestId(tree, "veto-timeline")).toBeUndefined();
    expect(headingsOf(tree, "h1")).not.toContain(COPY["publish.veto.done.head"]);
  });
});

describe("the done arm, and the refusals that wear its shape", () => {
  it("a read that fails outright is the unknown-link line, never an error screen", async () => {
    previewAnswer = async () => {
      throw new Error("the database is down");
    };
    expect(toldLine(await ask())).toBe(COPY["publish.veto.unknown"]);
  });

  it("a read that never comes back is bounded, and answers the same way", async () => {
    // A `catch` alone does not cover this: a request that never settles
    // never rejects. A read that settles a little *after* the deadline,
    // rather than one that never settles at all — a promise left pending for
    // the life of the process is a handle this file would leave behind.
    previewAnswer = () =>
      new Promise<PreviewResult>((resolve) => {
        setTimeout(() => resolve(LIVE), 3_000);
      });
    const started = Date.now();
    expect(toldLine(await ask())).toBe(COPY["publish.veto.unknown"]);
    expect(Date.now() - started).toBeLessThan(4_000);
  });
});
