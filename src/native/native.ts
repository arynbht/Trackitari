import type { Store } from "@/data/db";

export type Backup = {
  name: string;
  /** Milliseconds since 1970, as `new Date` takes them. */
  at: number;
  bytes: number;
  /** What is in it, or null when it couldn't be opened to count. */
  entries: number | null;
  clients: number | null;
  /** `update` was made before a new version, `restore` before going back to an older copy. */
  why: "day" | "update" | "restore" | "asked";
};

/** A folder on this computer. */
export type FoundFolder = { path: string; name: string; git: boolean; lastCommitAt: number | null };

/** One commit the person made, on any branch. `title` is the first line of its message. */
export type SeenCommit = { hash: string; at: number; title: string };

/** Claude Code was at work in `folder` at this moment. Never what was said. */
export type SeenSession = { folder: string; at: number };

/** The ways back when the data itself won't open. */
export type Rescue = { copies: () => Promise<Backup[]>; goBack: (name: string) => Promise<void> };

/** Everything the screens can't do themselves. The installed app does it in Rust. */
export interface Native {
  /** True for the made-up business, where nothing is saved and the clock stands still. */
  sample: boolean;
  store: Store;
  now: () => Date;
  /** Every copy on this computer, the newest first. */
  backups: () => Promise<Backup[]>;
  /** Makes a copy now, and in the second place too when there is one. */
  backupNow: () => Promise<void>;
  /** When this computer's newest copy in the second place was made. Null when there is none. */
  secondCopyAt: () => Promise<number | null>;
  /** Copies what is here now, then puts the data back as it was in this copy. */
  restore: (name: string) => Promise<void>;
  openBackups: () => Promise<void>;
  /**
   * Erases the data and every copy on this computer, and this computer's copies in the second place when
   * asked. It fails with the data still there. Once that is gone it says what couldn't be removed, or null.
   */
  erase: (secondPlaceToo: boolean) => Promise<string | null>;
  /** Which tools this computer has. */
  tools: () => Promise<{ git: boolean; claudeCode: boolean }>;
  /** Asks the person for folders in the computer's own window. Empty when they close it. */
  chooseFolders: (title: string, many: boolean) => Promise<string[]>;
  lookAtFolder: (path: string) => Promise<FoundFolder>;
  /** The person's own commits in a folder since a moment, the oldest first. */
  commits: (path: string, since: Date) => Promise<SeenCommit[]>;
  /** At most one moment for each folder in every five minutes, the oldest first. */
  sessions: (since: Date) => Promise<SeenSession[]>;
  /** The text of a calendar, from one of the calendar services the app knows. */
  calendar: (address: string) => Promise<string>;
  /** Saves into Downloads and says where. */
  saveFile: (name: string, bytes: Uint8Array) => Promise<string>;
  /** Opens a web page, a new email or a call in whatever the person uses for it. */
  openLink: (address: string) => Promise<void>;
  /** Called when a backup couldn't be made, with the reason. Returns a way to stop. */
  onBackupFailed: (work: (reason: string) => void) => () => void;
  /** Called every few minutes while the app runs, and as it starts. Returns a way to stop. */
  onTick: (work: () => void) => () => void;
}
