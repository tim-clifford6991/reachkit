// SPEC §5 — setup's one help line, on both steps: who runs a web address, and where to write when stuck.
import type React from "react";
import { fill, type Words } from "@/lib/presentation/copy/fill";

type Address = "chrome.footer.contact.address";

/** A sentence with our address inside it, split around it to draw it as a link. */
export function MailLine(p: { line: string; words: Words<Address> }): React.JSX.Element {
  const address = p.words["chrome.footer.contact.address"];
  const [before = "", after = ""] = fill(p.line, { address: "\u0000" }).split("\u0000");
  return (
    <>
      {before}
      <a className="link link-primary" href={`mailto:${address}`}>
        {address}
      </a>
      {after}
    </>
  );
}

/** `where` is off beside a named company: who runs the DNS is often not who bills for the address. */
export function SetupHelp(p: { where: boolean; words: Words<Address | "setup.help.where" | "offer.setup.help.all"> }): React.JSX.Element {
  return (
    <p className="min-w-0 text-sm text-base-content/80 wrap-anywhere" data-testid="setup-help">
      {p.where ? `${p.words["setup.help.where"]} ` : null}
      <MailLine line={p.words["offer.setup.help.all"]} words={p.words} />
    </p>
  );
}
