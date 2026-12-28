// A refused step's or field's line, and the way back in where the session ended.
import type React from "react";
import type { SetupWords } from "./words";

/** Whether the session ended: a 401, or the middleware's redirect to sign-in. */
export const signedOut = (response: Response): boolean => response.status === 401 || response.redirected;

/** Its own tab: what was typed is in this one. */
function SignIn({ words: w }: { words: SetupWords }): React.JSX.Element {
  return <a className="link ms-1" href="/signin" target="_blank" rel="noopener">{w["chrome.nav.signin"]} <span className="sr-only">{w["draft.live.new-tab"]}</span></a>;
}

export function Refused(p: { line: keyof SetupWords; words: SetupWords }): React.JSX.Element {
  const w = p.words;
  if (p.line === "setup.address.refused.held") {
    return (
      <div className="flex flex-col gap-2">
        <p>{w[p.line]}</p>
        <p>{w["setup.address.refused.held.yours"]}<SignIn words={w} /></p>
        <p>{w["setup.address.refused.held.help"]}</p>
      </div>
    );
  }
  return (
    <span>
      {w[p.line]}
      {p.line === "setup.refused.signed-out" ? <SignIn words={w} /> : null}
    </span>
  );
}
