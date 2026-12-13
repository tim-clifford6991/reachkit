import type React from "react";
import { enterDemo } from "@/app/(account)/app/_session/account";

/** An /app page drawn as the demo account. Each page enters the demo itself: Next renders a layout and its page in parallel. */
export function demo<P extends object>(Page: (p: P) => React.ReactNode | Promise<React.ReactNode>): (p: P) => React.JSX.Element {
  return function DemoPage(p: P): React.JSX.Element {
    enterDemo();
    return <Page {...p} />;
  };
}
