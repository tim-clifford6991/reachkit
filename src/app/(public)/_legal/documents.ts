// UI-SPEC S5 — which document each of the three legal routes is.
// src/app/(public)/_legal/documents.ts
//
// S5 is "one renderer for the three routes", so the only thing that differs
// between `/privacy`, `/terms` and `/imprint` is *which three keys* the
// renderer resolves. They are named here, once, as three frozen triples —
// not as a string discriminant a page passes and the renderer switches on.
// A triple is the whole difference between the routes, so a fourth legal
// document is a fourth entry here and a four-line `page.tsx`, and there is
// no branch in the renderer to extend.
import { Ban, Cookie, Database, Download, type LucideIcon } from "lucide-react";
import { ERASURE_DAYS } from "@/lib/config/constants";
import { LADDER_SLOTS } from "@/lib/account/offer/launch";
import { flowOpen, turned, turnedKey } from "@/lib/free-page/turn";
import { copy, type CopyKey } from "@/lib/presentation/copy";

/** The three sentences a legal page is made of: its title, the date the
 *  owner last revised it, and its body in Markdown. */
export interface LegalDocument {
  readonly title: CopyKey;
  /** The date alone — the renderer spends it in `legal.updated`'s slot, so
   *  the word "updated" is written once for all three documents and each
   *  document owes only its own date. */
  readonly updated: CopyKey;
  readonly body: CopyKey;
  /** The body's slots, filled from the constants the code runs on. */
  readonly vars?: Readonly<Record<string, string>>;
  /** A Markdown list drawn above the card; a document without one has none. */
  readonly summary?: CopyKey;
  /** The tile beside each summary item, in the list's order. */
  readonly summaryIcons?: readonly LucideIcon[];
  /** The route, for the tabs between the three documents. */
  readonly path: string;
  /** A figure the board draws in a section, by that section's anchor. */
  readonly figures?: Readonly<Record<string, LegalFigure>>;
}

/** The privacy board's three figures: the follow-up timeline, the provider table and the rights. */
export type LegalFigure = "follow-ups" | "providers" | "rights";

export const PRIVACY: LegalDocument = Object.freeze({
  title: "legal.privacy.title",
  updated: turnedKey("legal.privacy.updated"),
  body: "legal.privacy.body",
  vars: Object.freeze({
    erasureDays: String(ERASURE_DAYS),
    scan: turned("legal.privacy.scan.body"),
    email: turned("legal.privacy.email.body"),
    limited: turned("legal.privacy.limited.body"),
    again: turned("legal.privacy.again.body"),
    marketing: turned("legal.privacy.marketing.body"),
    kept: turned("legal.privacy.kept.body"),
    browser: flowOpen() ? ` ${copy("legal.privacy.browser.body")}` : "",
  }),
  summary: "legal.privacy.summary",
  summaryIcons: Object.freeze([Database, Ban, Cookie, Download]),
  path: "/privacy",
  figures: Object.freeze({
    "what-we-collect": "follow-ups",
    "service-providers": "providers",
    "your-rights": "rights",
  } as const),
});

export const TERMS: LegalDocument = Object.freeze({
  title: "legal.terms.title",
  updated: turnedKey("legal.terms.updated"),
  body: "legal.terms.body",
  vars: Object.freeze({ ...LADDER_SLOTS, service: turned("legal.terms.service.body"), free: turned("legal.terms.free.body"), live: flowOpen() ? ` ${copy("legal.terms.live.body")}` : "", use: flowOpen() ? ` ${copy("turn.terms.use")}` : "" }),
  path: "/terms",
});

export const IMPRINT: LegalDocument = Object.freeze({
  title: "legal.imprint.title",
  updated: "legal.imprint.updated",
  body: "legal.imprint.body",
  path: "/imprint",
});

/** Not a tab: the agreement is read from the Terms and the privacy notice that link it. */
export const DPA: LegalDocument = Object.freeze({
  title: "legal.dpa.title",
  updated: "legal.dpa.updated",
  body: "legal.dpa.body",
  vars: Object.freeze({ erasureDays: String(ERASURE_DAYS) }),
  path: "/dpa",
  figures: Object.freeze({ "sub-processors-annex-iv": "providers" } as const),
});

/** The tabs' order: Privacy · Terms · Imprint. */
export const LEGAL_DOCUMENTS: readonly LegalDocument[] = Object.freeze([PRIVACY, TERMS, IMPRINT]);
