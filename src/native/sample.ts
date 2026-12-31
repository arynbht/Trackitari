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
    onBackupFailed: () => () => undefined,
  };
}
