import type { Db } from "../client";
import { DEMO_NOW } from "./sample";

/** The sample workspace. It lives in memory and starts over with the app. */
export async function demoDb(): Promise<Db> {
  const [{ embeddedDatabase }, { fillSample }] = await Promise.all([import("./embedded"), import("./sample")]);
  const { db, pg } = await embeddedDatabase();
  await pg.exec(`set app.now = '${DEMO_NOW.toISOString()}'`);
  await fillSample(db);
  return db;
}
