import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { refusal, testDatabase } from "@test/database";
import { mailCounts } from "@/db/schema";
import type * as client from "@/db/client";
import { sendMail } from "./mail";

let d: Awaited<ReturnType<typeof testDatabase>>;
const { post } = vi.hoisted(() => ({ post: vi.fn(async () => ({ error: null })) }));
vi.mock("resend", () => ({
  Resend: class {
    emails = { send: post };
  },
}));
vi.mock("@/db/client", async (original) => ({
  ...(await original<typeof client>()),
  asService: (work: Parameters<typeof d.asServer>[0]) => d.asServer(work),
}));
beforeAll(async () => {
  vi.stubEnv("RESEND_API_KEY", "re_x");
  vi.stubEnv("MAIL_FROM", "hello@app.example");
  d = await testDatabase();
});
afterAll(() => {
  vi.unstubAllEnvs();
  return d.close();
});

test("a workspace can send a hundred emails a day, and another's are counted apart", async () => {
  const [busy, quiet] = [await d.workspace(), await d.workspace()];
  const mail = (workspaceId: string) =>
    sendMail({
      to: "books@tide.example",
      subject: "Hello",
      paragraphs: [],
      link: { label: "Open", url: "https://app.example" },
      fromName: "Pike",
      key: crypto.randomUUID(),
      workspaceId,
    });
  const day = new Date().toISOString().slice(0, 10);
  await d.db.insert(mailCounts).values({ workspaceId: busy.id, day, sent: 99 });
  await mail(busy.id);
  expect(await refusal(mail(busy.id))).toMatch(/most in one day/);
  await mail(quiet.id);
  expect(post).toHaveBeenCalledTimes(2);
});
