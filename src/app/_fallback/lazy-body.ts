// An error screen's body, fetched only once a screen fails; a chunk that cannot load (an old tab after a deploy) reloads
// the page once rather than draw nothing. Once is read from the navigation itself, so nothing is stored in the browser.
import { lazy, type ComponentType, type LazyExoticComponent } from "react";

export function lazyBody<P extends object>(load: () => Promise<{ default: ComponentType<P> }>): LazyExoticComponent<ComponentType<P>> {
  return lazy(() =>
    load().catch((error: unknown) => {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      if (nav?.type === "reload") throw error;
      location.reload();
      return new Promise<never>(() => undefined);
    })
  );
}
