import { useSyncExternalStore } from "react";

/** A tiny router: the address bar is the only state, so links and Back just work. */

function subscribe(notify: () => void): () => void {
  addEventListener("popstate", notify);
  return () => removeEventListener("popstate", notify);
}

export const usePath = (): string => useSyncExternalStore(subscribe, () => location.pathname);

/** Accepts a path with a section, such as "/proof#names". */
export function goTo(address: string): void {
  if (address !== location.pathname + location.hash) history.pushState(null, "", address);
  scrollTo(0, 0);
  dispatchEvent(new PopStateEvent("popstate"));
  requestAnimationFrame(scrollToSection); // once the new page is showing
}

/** Scroll to the section named in the address, if there is one. */
export function scrollToSection(): void {
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}
