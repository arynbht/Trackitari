export const LOOK_COOKIE = "look";
export const LOOKS = ["device", "light", "dark"] as const;
export type Look = (typeof LOOKS)[number];

/** The look someone chose on this device. Anything else in the cookie follows the device. */
export const lookFrom = (value: string | undefined): Look => LOOKS.find((look) => look === value) ?? "device";
