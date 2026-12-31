import { redirect } from "next/navigation";
import { supabase } from "@/server/supabase";

/** Ends this device's session. A POST, so a link on another site can't sign anyone out. */
export async function POST() {
  await (await supabase()).auth.signOut({ scope: "local" });
  redirect("/sign-in");
}
