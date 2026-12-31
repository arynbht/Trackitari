import { sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { testDatabase } from "@test/database";

const claims = vi.fn();
let d: Awaited<ReturnType<typeof testDatabase>>;

vi.mock("react", async (original) => ({ ...(await original<object>()), cache: (work: unknown) => work }));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("./supabase", () => ({ supabase: async () => ({ auth: { getClaims: claims } }) }));
vi.mock("@/db/client", async (original) => ({
  ...(await original<object>()),
  asUser: (userId: string, work: Parameters<typeof d.as>[1]) => d.as(userId, work),
}));

const { currentUserId, signInStep } = await import("./member");

beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

const signedIn = (sub: string, aal: string) => claims.mockResolvedValue({ data: { claims: { sub, aal } } });
const addApp = (userId: string, status: string) =>
  d.db.execute(sql`insert into auth.mfa_factors (id, user_id, status, factor_type, created_at, updated_at)
    values (gen_random_uuid(), ${userId}, ${status}::auth.factor_status, 'totp', now(), now())`);

test("an email code is enough for someone with no app, or one they never finished adding", async () => {
  const me = await d.person();
  await addApp(me, "unverified");
  signedIn(me, "aal1");
  expect(await currentUserId()).toBe(me);
});

test("someone with an app isn't signed in until its code came too", async () => {
  const me = await d.person();
  await addApp(me, "verified");
  signedIn(me, "aal1");
  expect(await signInStep()).toEqual({ step: "code" });
  expect(await currentUserId()).toBeNull();
  signedIn(me, "aal2");
  expect(await currentUserId()).toBe(me);
});

test("another person's app changes nothing for me", async () => {
  const [me, them] = [await d.person(), await d.person()];
  await addApp(them, "verified");
  signedIn(me, "aal1");
  expect(await currentUserId()).toBe(me);
});

test("nobody signed in is nobody", async () => {
  claims.mockResolvedValue({ data: null });
  expect(await signInStep()).toEqual({ step: "email" });
});
