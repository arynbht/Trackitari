import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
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
    // Rust counts in seconds, the screens in milliseconds.
    backups: async () =>
      (await call<{ name: string; bytes: number; made_at: number }[]>("backup_list")).map(({ made_at, ...backup }) => ({
        ...backup,
        at: made_at * 1000,
      })),
    saveFile: (name, bytes) => call("file_save", { name, bytes: [...bytes] }),
    openLink: (address) => openUrl(address),
    onBackupFailed: (work) => {
      const stop = listen<string>("backup-failed", (event) => work(event.payload));
      return () => void stop.then((off) => off());
    },
  };
}
