import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { env } from "./env";

/** Supabase for sign-in only. Data goes through src/db/client.ts. */
export async function supabase() {
  const jar = await cookies();
  return createServerClient(env.supabaseUrl, env.supabaseKey, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (all) => {
        try {
          for (const { name, value, options } of all) jar.set(name, value, options);
        } catch {
          // A page can't set cookies while it renders. proxy.ts has already refreshed them.
        }
      },
    },
  });
}
