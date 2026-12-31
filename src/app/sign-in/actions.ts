"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { passSecondStep } from "@/server/second-step";
import { supabase } from "@/server/supabase";
import { afterSignIn, inviteFrom } from "./after";

export type SignInState = { step: "email" | "code"; email: string; error: string | null };

const emailInput = z.email().trim().toLowerCase().max(254);

export async function sendCode(_: SignInState, form: FormData): Promise<SignInState> {
  const typed = String(form.get("email") ?? "");
  const email = emailInput.safeParse(typed);
  if (!email.success) return { step: "email", email: typed, error: "That doesn't look like an email address." };
  const { error } = await (await supabase()).auth.signInWithOtp({ email: email.data });
  if (error) {
    console.error("Sending a sign-in code failed", error.code);
    const tooMany = error.status === 429;
    return {
      step: "email",
      email: email.data,
      error: tooMany
        ? "You've asked for a few codes already. Wait a minute, then try again."
        : "The code didn't send. Try again.",
    };
  }
  return { step: "code", email: email.data, error: null };
}

export async function checkCode(_: SignInState, form: FormData): Promise<SignInState> {
  const email = emailInput.safeParse(form.get("email"));
  const token = String(form.get("code") ?? "").replace(/\s/g, "");
  const wrong: SignInState = {
    step: "code",
    email: email.data ?? "",
    error: "That code is wrong or too old. Ask for a new one.",
  };
  if (!email.success || !/^\d{6}$/.test(token)) return wrong;
  const { error } = await (await supabase()).auth.verifyOtp({ email: email.data, token, type: "email" });
  if (error) return wrong;
  // Someone with a second step is asked for it there, and goes on from there.
  redirect(afterSignIn(inviteFrom(form.get("join"))));
}

export async function checkAppCode(_: string | null, form: FormData): Promise<string | null> {
  const wrong = await passSecondStep(String(form.get("code") ?? ""));
  if (wrong) return wrong;
  redirect(afterSignIn(inviteFrom(form.get("join"))));
}
