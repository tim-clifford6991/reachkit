import type React from "react";

/** A sentence with our address in it, as a link that writes to us; written out for a browser that opens no mail program. */
export function WriteTo(p: { line: string; address: string }): React.JSX.Element {
  const [before, after] = p.line.split("{address}");
  return (
    <>
      {before}
      <a className="link link-primary wrap-anywhere" href={`mailto:${p.address}`}>{p.address}</a>
      {after}
    </>
  );
}
