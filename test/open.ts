import { vi } from "vitest";
import { memoryStore } from "@/data/memory";
import type { Native } from "@/native/native";
import { fillSample, SAMPLE_NOW } from "@/sample/fill";
import { openApp } from "@/ui/app";

/**
 * Opens the app on a real data file in memory for a screen's test, and returns what it runs on. Give
 * `empty` for someone who just installed it, and any part of `Native` the test wants to answer itself.
 */
export async function openForTest({ empty = false, ...own }: { empty?: boolean } & Partial<Native> = {}) {
  const { store } = await memoryStore();
  if (!empty) await store.write(fillSample);
  const native: Native = {
    sample: false,
    store,
    now: () => SAMPLE_NOW,
    backups: vi.fn(async () => []),
    backupNow: vi.fn(async () => undefined),
    secondCopyAt: vi.fn(async () => null),
    restore: vi.fn(async () => undefined),
    openBackups: vi.fn(async () => undefined),
    erase: vi.fn(async () => {
      native.store = (await memoryStore()).store;
      return null;
    }),
    tools: vi.fn(async () => ({ git: true, claudeCode: true })),
    chooseFolders: vi.fn(async () => []),
    lookAtFolder: vi.fn(async (path: string) => ({ path, name: path, git: true, lastCommitAt: null })),
    commits: vi.fn(async () => []),
    sessions: vi.fn(async () => []),
    calendar: vi.fn(async () => "BEGIN:VCALENDAR\r\nEND:VCALENDAR"),
    saveFile: vi.fn(async (name: string) => `/Downloads/${name}`),
    openLink: vi.fn(async () => undefined),
    onBackupFailed: () => () => undefined,
    onTick: () => () => undefined,
    ...own,
  };
  openApp(native);
  // happy-dom has no windows of its own.
  HTMLDialogElement.prototype.showModal = function open() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
  return native;
}
