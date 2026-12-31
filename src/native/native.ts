import type { Store } from "@/data/db";

export type Backup = {
  name: string;
  /** Milliseconds since 1970, as `new Date` takes them. */
  at: number;
  bytes: number;
};

/** Everything the screens can't do themselves. The installed app does it in Rust. */
export interface Native {
  /** True for the made-up business, where nothing is saved and the clock stands still. */
  sample: boolean;
  store: Store;
  now: () => Date;
  backups: () => Promise<Backup[]>;
  /** Saves into Downloads and says where. */
  saveFile: (name: string, bytes: Uint8Array) => Promise<string>;
  /** Opens a web page, a new email or a call in whatever the person uses for it. */
  openLink: (address: string) => Promise<void>;
  /** Called when a backup couldn't be made, with the reason. Returns a way to stop. */
  onBackupFailed: (work: (reason: string) => void) => () => void;
}
