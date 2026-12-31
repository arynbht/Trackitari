import { redirect } from "next/navigation";
import { supabase } from "@/server/supabase";

/** Ends this device's session, or every one. A POST, so a link on another site can't sign anyone out. */
export async function POST(request: Request) {
  const everywhere = (await request.formData()).get("where") === "everywhere";
  await (await supabase()).auth.signOut({ scope: everywhere ? "global" : "local" });
  redirect("/sign-in");
}
