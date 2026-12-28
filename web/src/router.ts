import { useSyncExternalStore } from "react";

/** A tiny router: the address bar is the only state, so links and Back just work. */

function subscribe(notify: () => void): () => void {
  addEventListener("popstate", notify);
  return () => removeEventListener("popstate", notify);
}

export const usePath = (): string => useSyncExternalStore(subscribe, () => location.pathname);

export function goTo(path: string): void {
  if (path !== location.pathname) history.pushState(null, "", path);
  scrollTo(0, 0);
  dispatchEvent(new PopStateEvent("popstate"));
}
