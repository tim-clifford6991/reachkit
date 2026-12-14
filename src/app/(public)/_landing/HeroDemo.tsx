"use client";
// The hero's right column from `sm`: the live demo, framed from its own host at a desktop's 1024×800 so the app draws
// its side panel, scaled to the column. It starts only after the landing's `load` and an idle moment, so it never
// competes with the landing's first paint; phones never start it. The box keeps its size, so the swap shifts nothing.
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { preconnect } from "react-dom";
import { FLOAT } from "@/ui/lift";
import { readThemeChoice, subscribeThemeChoice } from "@/app/_theme/theme";

const WIDTH = 1024;
const SM = "(min-width: 640px)";

export function HeroDemo({ origin, title }: { origin: string; title: string }): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [scale, setScale] = useState(0);

  useEffect(() => {
    if (!window.matchMedia(SM).matches) return;
    preconnect(origin);
    const idle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 1));
    const start = (): void => void idle(() => setSrc(`${origin}/app?theme=${readThemeChoice()}`), { timeout: 1000 });
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    const resized = new ResizeObserver((entries) => setScale((entries[0]?.contentRect.width ?? 0) / WIDTH));
    if (box.current) resized.observe(box.current);
    const unsubscribe = subscribeThemeChoice(() => frame.current?.contentWindow?.postMessage(readThemeChoice(), origin));
    return () => {
      window.removeEventListener("load", start);
      resized.disconnect();
      unsubscribe();
    };
  }, [origin]);

  return (
    <div className={`mockup-browser border-base-300 bg-base-100 w-full scroll-mt-20 border ${FLOAT} max-sm:hidden`}>
      <div className="mockup-browser-toolbar">
        <div className="input min-w-0">{new URL(origin).host}</div>
      </div>
      <div ref={box} className="border-base-300 relative aspect-[32/25] overflow-hidden border-t">
        {!ready && <div className="skeleton absolute inset-0 rounded-none" />}
        {src !== null && (
          <iframe
            ref={frame}
            src={src}
            title={title}
            onLoad={() => setReady(true)}
            className={`absolute top-0 left-0 h-[800px] w-[1024px] origin-top-left ${ready ? "" : "invisible"}`}
            style={{ transform: `scale(${scale})` }}
          />
        )}
      </div>
    </div>
  );
}
