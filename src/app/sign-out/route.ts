import { redirect } from "next/navigation";
import { supabase } from "@/server/supabase";

/** Ends this device's session, every other one, or all of them. A POST, so a link on another site can't sign anyone out. */
export async function POST(request: Request) {
  const where = (await request.formData()).get("where");
  const scope = where === "everywhere" ? "global" : where === "elsewhere" ? "others" : "local";
  const { error } = await (await supabase()).auth.signOut({ scope });
  redirect(scope === "others" ? (error ? "/settings?devices=failed" : "/settings?devices=ended") : "/sign-in");
}
