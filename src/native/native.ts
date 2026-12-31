import type { Store } from "@/data/db";

export type Backup = { name: string; at: number; bytes: number };

/** Everything the screens can't do themselves. The installed app does it in Rust. */
export interface Native {
  /** True for the made-up business, where nothing is saved and the clock stands still. */
  sample: boolean;
  store: Store;
  now: () => Date;
  backups: () => Promise<Backup[]>;
  /** Called when a backup couldn't be made, with the reason. Returns a way to stop. */
  onBackupFailed: (work: (reason: string) => void) => () => void;
}
