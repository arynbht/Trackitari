import "server-only";
import { Refusal } from "./action";
import { logFailure } from "./log";
import { supabase } from "./supabase";

export type App = { id: string; addedAt: string };
export type NewApp = { id: string; picture: string; key: string };

const WRONG = "That code is wrong or has run out. Type the one your app shows now.";
const digits = (typed: string) => typed.replace(/\s/g, "");

const mfa = async () => (await supabase()).auth.mfa;

/** The apps whose codes this person signs in with. */
export async function appsOf(): Promise<App[]> {
  const { data, error } = await (await mfa()).listFactors();
  if (error) throw error;
  return data.totp.map(({ id, created_at }) => ({ id, addedAt: created_at }));
}

/** A picture to scan with an app. Nothing changes until a code from the app comes back. */
export async function addApp(): Promise<NewApp> {
  const factors = await mfa();
  const { data: old, error: unread } = await factors.listFactors();
  if (unread) throw unread;
  for (const factor of old.all) {
    if (factor.status === "unverified") await factors.unenroll({ factorId: factor.id });
  }
  const { data, error } = await factors.enroll({
    factorType: "totp",
    friendlyName: `App ${crypto.randomUUID().slice(0, 8)}`,
    issuer: "Trackitari",
  });
  if (error) {
    logFailure("Starting two-step sign-in failed", error);
    throw new Refusal("That didn't start. Try again.");
  }
  return { id: data.id, picture: encoded(data.totp.qr_code), key: data.totp.secret };
}

/** Supabase sends the picture as raw SVG text after a comma, which a browser can cut short or refuse. */
const encoded = (address: string) =>
  `data:image/svg+xml;base64,${Buffer.from(address.slice(address.indexOf(",") + 1)).toString("base64")}`;

export async function confirmApp(id: string, typed: string): Promise<void> {
  if (!(await isRight(id, typed))) throw new Refusal(WRONG);
}

/** Supabase itself refuses this to a session that never gave a code from an app. */
export async function removeApp(id: string): Promise<void> {
  const { auth } = await supabase();
  const { error } = await auth.mfa.unenroll({ factorId: id });
  if (error) {
    logFailure("Removing an app failed", error);
    throw new Refusal("That app is still on. Sign out, sign in with its code, then try again.");
  }
  await auth.refreshSession();
}

/** Checks a code against each of the person's apps. Returns what is wrong in words, or null. */
export async function passSecondStep(typed: string): Promise<string | null> {
  if (!/^\d{6}$/.test(digits(typed))) return WRONG;
  const { data, error } = await (await mfa()).listFactors();
  if (error) return "Your sign-in has run out. Start again with your email.";
  for (const { id } of data.totp) if (await isRight(id, typed)) return null;
  return WRONG;
}

async function isRight(factorId: string, typed: string): Promise<boolean> {
  const code = digits(typed);
  if (!/^\d{6}$/.test(code)) return false;
  const { error } = await (await mfa()).challengeAndVerify({ factorId, code });
  return !error;
}
