import { useSyncExternalStore } from "react";
import { vi } from "vitest";

/** The page's address as Next gives it, following `history.replaceState`. Use it in place of `next/navigation`. */
export function navigation() {
  const listeners = new Set<() => void>();
  const replace = window.history.replaceState.bind(window.history);
  window.history.replaceState = (...to) => {
    replace(...to);
    for (const tell of listeners) tell();
  };
  const listen = (tell: () => void) => {
    listeners.add(tell);
    return () => listeners.delete(tell);
  };
  const router = { push: vi.fn(), replace: vi.fn() };
  return {
    router,
    useRouter: () => router,
    useSearchParams: () => new URLSearchParams(useSyncExternalStore(listen, () => window.location.search)),
    unstable_rethrow: () => {},
  };
}
