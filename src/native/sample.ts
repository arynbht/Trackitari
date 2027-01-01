import wasm from "sql.js/dist/sql-wasm.wasm?url";
import { memoryStore } from "@/data/memory";
import { addDays, instantAt } from "@/domain/time";
import { fillSample, SAMPLE_NOW, SAMPLE_TODAY, SAMPLE_ZONE } from "@/sample/fill";
import type { Backup, Native } from "./native";

/** Days ago, minutes after midnight, entries and clients. */
const COPIES: [number, number, number, number, Backup["why"]][] = [
  [0, 544, 412, 5, "day"],
  [1, 531, 405, 5, "day"],
  [2, 552, 398, 5, "update"],
  [5, 520, 381, 4, "day"],
  [6, 515, 374, 4, "day"],
  [7, 541, 362, 4, "day"],
  [8, 529, 355, 4, "day"],
  [9, 533, 349, 4, "day"],
  [12, 526, 330, 4, "day"],
  [13, 538, 322, 4, "day"],
  [14, 522, 315, 4, "day"],
];

const copyOf = ([days, minute, entries, clients, why]: (typeof COPIES)[number]): Backup => {
  const at = instantAt(addDays(SAMPLE_TODAY, -days), minute, SAMPLE_ZONE).getTime();
  return { name: `${why}-${at}.db`, at, bytes: entries * 1_000, entries, clients, why };
};

/** A made-up business in an ordinary web page. Nothing is saved, sent or fetched. */
export async function openSample(): Promise<Native> {
  const { store } = await memoryStore(() => wasm);
  let copies = COPIES.map(copyOf);
  // `?first` shows the app as it is before anything is set up.
  if (!new URLSearchParams(window.location.search).has("first")) await store.write(fillSample);
  const native: Native = {
    sample: true,
    store,
    now: () => SAMPLE_NOW,
    backups: async () => copies,
    backupNow: async () => undefined,
    secondCopyAt: async () => copyOf(COPIES[0]!).at,
    restore: async () => undefined,
    openBackups: async () => undefined,
    async erase() {
      native.store = (await memoryStore(() => wasm)).store;
      copies = [];
      return null;
    },
    tools: async () => ({ git: true, claudeCode: true }),
    chooseFolders: async () => ["C:\\Users\\pike\\Projects\\orders-form"],
    lookAtFolder: async (path) => ({ path, name: path.split("\\").at(-1) ?? path, git: true, lastCommitAt: null }),
    commits: async () => [],
    sessions: async () => [],
    calendar: async () => "BEGIN:VCALENDAR\r\nEND:VCALENDAR",
    async saveFile(name, bytes) {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      return name;
    },
    async openLink(address) {
      window.location.href = address;
    },
    onBackupFailed: () => () => undefined,
    onTick: () => () => undefined,
  };
  return native;
}
