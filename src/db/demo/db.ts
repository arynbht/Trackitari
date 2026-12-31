import type { Db } from "../client";
import { DEMO_NOW } from "./cast";

/** The sample workspace. It lives in memory and starts over with the app. */
export async function demoDb(): Promise<Db> {
  const [{ embeddedDatabase }, { fillSample }] = await Promise.all([import("./embedded"), import("./sample")]);
  const { db, pg } = await embeddedDatabase();
  await pg.exec(`set app.now = '${DEMO_NOW.toISOString()}'`);
  await fillSample(db);
  // A real server keeps count of its rows by itself. Without the counts it plans badly, and pages are slow.
  await pg.exec("analyze");
  return db;
}
