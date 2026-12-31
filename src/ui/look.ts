const KEY = "look";
export const LOOKS = ["device", "light", "dark"] as const;
export type Look = (typeof LOOKS)[number];

/** The look chosen on this computer. Anything else that was kept follows the computer. */
export const chosenLook = (): Look => LOOKS.find((look) => look === window.localStorage.getItem(KEY)) ?? "device";

/** Dresses the whole window, and remembers it for the next start. */
export function wear(look: Look): void {
  window.localStorage.setItem(KEY, look);
  document.documentElement.dataset.look = look;
}
