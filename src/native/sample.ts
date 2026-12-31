import wasm from "sql.js/dist/sql-wasm.wasm?url";
import { memoryStore } from "@/data/memory";
import { fillSample, SAMPLE_NOW } from "@/sample/fill";
import type { Native } from "./native";

/** A made-up business in an ordinary web page. Nothing is saved, sent or fetched. */
export async function openSample(): Promise<Native> {
  const { store } = await memoryStore(() => wasm);
  await store.write(fillSample);
  return {
    sample: true,
    store,
    now: () => SAMPLE_NOW,
    backups: async () => [],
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
  };
}
