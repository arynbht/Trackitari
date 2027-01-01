import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { storeOn } from "@/data/db";
import type { Backup, FoundFolder, Native, Rescue } from "./native";

/** Rust sends its errors as sentences. Make them errors, so every caller handles one kind. */
async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  }
}

// Rust counts in seconds, the screens in milliseconds.
const inSeconds = (moment: Date) => Math.floor(moment.getTime() / 1000);
const inMilliseconds = <T extends { at: number }>(rows: T[]): T[] => rows.map((row) => ({ ...row, at: row.at * 1000 }));

/** A file goes to Rust as text, so a large one goes a piece at a time. */
const PIECE = 1_000_000;

const on = <T>(event: string, work: (said: T) => void) => {
  const stop = listen<T>(event, ({ payload }) => work(payload));
  return () => void stop.then((off) => off());
};

/** Puts a copy in the place of data that won't open, then starts again on it. */
export const rescue: Rescue = {
  copies: async () => inMilliseconds(await call<Backup[]>("rescue_list")),
  async goBack(name) {
    await call("rescue", { name });
    window.location.reload();
  },
};

/** The installed app, once it has let go of anything the last window left half done. */
export async function openInstalled(): Promise<Native> {
  await call("db_start");
  return {
    sample: false,
    store: storeOn((sql, params) => call("db_run", { statement: { sql, params } })),
    now: () => new Date(),
    backups: async () => inMilliseconds(await call<Backup[]>("backup_list")),
    backupNow: () => call("backup_now"),
    async secondCopyAt() {
      const at = await call<number | null>("backup_second");
      return at && at * 1000;
    },
    restore: (name) => call("backup_restore", { name }),
    openBackups: () => call("backup_open"),
    erase: (secondToo) => call("data_erase", { secondToo }),
    tools: () => call("tools_found"),
    async chooseFolders(title, many) {
      const chosen = await open({ title, directory: true, multiple: many });
      return chosen === null ? [] : [chosen].flat();
    },
    async lookAtFolder(path) {
      const { lastCommitAt, ...folder } = await call<FoundFolder>("folder_look", { path });
      return { ...folder, lastCommitAt: lastCommitAt && lastCommitAt * 1000 };
    },
    commits: async (path, since) => inMilliseconds(await call("folder_commits", { path, since: inSeconds(since) })),
    sessions: async (since) => inMilliseconds(await call("sessions_read", { since: inSeconds(since) })),
    calendar: (address) => call("calendar_read", { address }),
    async saveFile(name, bytes) {
      const path = await call<string>("file_save", { name, bytes: [...bytes.subarray(0, PIECE)] });
      for (let at = PIECE; at < bytes.length; at += PIECE) {
        await call("file_add", { path, bytes: [...bytes.subarray(at, at + PIECE)] });
      }
      return path;
    },
    openLink: (address) =>
      openUrl(address).catch(() => {
        // Not what went wrong: it quotes the address, and an email's has the client and the whole message in it.
        throw new Error("Nothing on this computer opened that link.");
      }),
    onBackupFailed: (work) => on<string>("backup-failed", work),
    onTick: (work) => on("tick", work),
  };
}
