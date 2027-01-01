const KEY = "look";
export const LOOKS = ["device", "light", "dark"] as const;
export type Look = (typeof LOOKS)[number];

/** The look chosen on this computer. Anything else that was kept follows the computer. */
export const chosenLook = (): Look => LOOKS.find((look) => look === window.localStorage.getItem(KEY)) ?? "device";

/** As before anyone chose: the window looks as the computer does. */
export function forgetLook(): void {
  window.localStorage.removeItem(KEY);
  document.documentElement.dataset.look = "device";
}

/** Dresses the whole window, and remembers it for the next start. */
export function wear(look: Look): void {
  window.localStorage.setItem(KEY, look);
  document.documentElement.dataset.look = look;
}
