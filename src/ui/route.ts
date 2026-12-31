import { useMemo, useSyncExternalStore } from "react";

/** Where the person is, kept after the # so it works from a file and a web page alike. */
export type Route = { path: string; params: URLSearchParams };

export function parseRoute(hash: string): Route {
  const [path = "", query = ""] = hash.replace(/^#/, "").split("?", 2);
  return { path: path.replace(/\/$/, "") || "/today", params: new URLSearchParams(query) };
}

function listen(changed: () => void) {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(listen, () => window.location.hash);
  return useMemo(() => parseRoute(hash), [hash]);
}

export function go(href: string): void {
  window.location.hash = href;
}
