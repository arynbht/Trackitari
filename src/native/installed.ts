import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { storeOn } from "@/data/db";
import type { Native } from "./native";

/** Rust sends its errors as sentences. Make them errors, so every caller handles one kind. */
async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  }
}

/** The installed app, once it has let go of anything the last window left half done. */
export async function openInstalled(): Promise<Native> {
  await call("db_start");
  return {
    sample: false,
    store: storeOn((sql, params) => call("db_run", { statement: { sql, params } })),
    now: () => new Date(),
    backups: () => call("backup_list"),
    onBackupFailed: (work) => {
      const stop = listen<string>("backup-failed", (event) => work(event.payload));
      return () => void stop.then((off) => off());
    },
  };
}
