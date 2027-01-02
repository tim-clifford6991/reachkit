// A line that offers the free page, with those words leading to the closing's field. It holds no copy key, so the browser can draw it too.
import type React from "react";

/** The closing of every tool page (`START_ID`). */
const START = "#start";

export function ToStart(p: { line: string; free: string }): React.JSX.Element {
  const at = p.line.indexOf(p.free);
  if (at < 0) return <span>{p.line}</span>;
  return (
    <span>
      {p.line.slice(0, at)}
      <a href={START} className="link font-semibold">
        {p.free}
      </a>
      {p.line.slice(at + p.free.length)}
    </span>
  );
}
