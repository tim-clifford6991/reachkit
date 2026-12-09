// An error screen's body, fetched only once a screen fails; a chunk that cannot load (an old tab after a deploy) reloads
// the path once rather than draw nothing, and a second failure on the same path is thrown as before.
import { lazy, type ComponentType, type LazyExoticComponent } from "react";

export function lazyBody<P extends object>(load: () => Promise<{ default: ComponentType<P> }>): LazyExoticComponent<ComponentType<P>> {
  return lazy(() =>
    load().catch((error: unknown) => {
      const once = `rk-error-body-reload:${location.pathname}`;
      if (sessionStorage.getItem(once) !== null) throw error;
      sessionStorage.setItem(once, "1");
      location.reload();
      return new Promise<never>(() => undefined);
    })
  );
}
