import { notFound, redirect } from "next/navigation";
import { restartDemo } from "@/db/client";
import { env } from "@/server/env";

/** Starts the sample workspace over. There is no such page in the real app. */
export function POST() {
  if (!env.demo) notFound();
  restartDemo();
  redirect("/today");
}
