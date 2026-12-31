import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { testDatabase } from "@test/database";
import { Refusal } from "./action";
import { saveTerms, termsForm, termsOf } from "./people";
import { books } from "./reports/reports-fixture";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

const TERMS = { contractor: true, payCents: 5500, weekMinutes: 1200 };

describe("what someone is paid", () => {
  test("an owner sets it, changes it and reads it back", async () => {
    const b = await books(d);
    await b.run((tx) => saveTerms(tx, b.owner, b.sam, TERMS));
    await b.run((tx) => saveTerms(tx, b.owner, b.sam, { ...TERMS, payCents: null }));
    expect(await b.run((tx) => termsOf(tx, b.owner))).toEqual(new Map([[b.sam, { ...TERMS, payCents: null }]]));
  });

  test("a member can't read or set it, not even their own, whatever the app believes", async () => {
    const b = await books(d);
    await b.run((tx) => saveTerms(tx, b.owner, b.sam, TERMS));
    const forged = { ...b.owner, userId: b.sam };
    for (const who of [b.member, forged]) {
      expect((await b.asSam((tx) => termsOf(tx, who))).size).toBe(0);
      await expect(b.asSam((tx) => saveTerms(tx, who, b.sam, { ...TERMS, payCents: 1 }))).rejects.toThrow();
    }
    expect((await b.run((tx) => termsOf(tx, b.owner))).get(b.sam)?.payCents).toBe(5500);
  });

  test("someone from another workspace is refused", async () => {
    const [mine, theirs] = [await books(d), await books(d)];
    await expect(mine.run((tx) => saveTerms(tx, mine.owner, theirs.sam, TERMS))).rejects.toThrow(Refusal);
  });
});

describe("what the window sends", () => {
  const typed = { userId: "3f1f6a52-7c3e-4c55-9f5e-0a2f5d7f4b11", contractor: false, pay: "42.50", weekHours: "37.5" };

  test("pay is money and a week is hours", () => {
    expect(termsForm.parse(typed).terms).toEqual({ contractor: false, payCents: 4250, weekMinutes: 2250 });
    expect(termsForm.parse({ ...typed, pay: " " }).terms.payCents).toBeNull();
    expect(termsForm.parse({ ...typed, weekHours: "0" }).terms.weekMinutes).toBe(0);
  });

  test.each([{ pay: "a lot" }, { pay: "-5" }, { weekHours: "" }, { weekHours: "169" }, { weekHours: "-1" }])(
    "%j is refused",
    (wrong) => {
      expect(termsForm.safeParse({ ...typed, ...wrong }).success).toBe(false);
    },
  );
});
