import { createHmac } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { ownerOf, testDatabase } from "@test/database";
import { POST } from "@/app/api/receipts/route";
import type * as client from "@/db/client";
import { files, memberships } from "@/db/schema";
import { newReceiptAddress, receiptAddress } from "./receipts";
import { download, readReceiptEvent, receivedEmail, takeReceipts, type Mailbox } from "./receipts-mail";

let d: Awaited<ReturnType<typeof testDatabase>>;
vi.mock("@/db/client", async (original) => ({
  ...(await original<typeof client>()),
  asService: (work: Parameters<typeof d.asServer>[0]) => d.asServer(work),
}));

const KEY = Buffer.from("a made up key for these tests").toString("base64");
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());
beforeEach(() => {
  vi.stubEnv("RECEIPTS_DOMAIN", "receipts.example");
  vi.stubEnv("RESEND_WEBHOOK_SECRET", `whsec_${KEY}`);
  vi.stubEnv("RESEND_API_KEY", "re_x");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const PDF = new TextEncoder().encode("%PDF-1.7 a receipt");
const photo = (size: number) => {
  const bytes = new Uint8Array(size);
  bytes.set([0xff, 0xd8, 0xff, 0xe0]);
  return bytes;
};

function signed(text: string, at = Date.now(), key = KEY) {
  const seconds = String(Math.floor(at / 1000));
  const signature = createHmac("sha256", Buffer.from(key, "base64"))
    .update(`msg_1.${seconds}.${text}`)
    .digest("base64");
  return { "svix-id": "msg_1", "svix-timestamp": seconds, "svix-signature": `v1,${signature}` };
}
const post = (body: string, headers: Record<string, string> = signed(body)) =>
  POST(new Request("https://time.example/api/receipts", { method: "POST", headers, body }));

type Sent = { name?: string; type?: string; content: Uint8Array; size?: number };

/** Resend's side: what was attached, read by an address for each. */
function mailbox(...sent: Sent[]) {
  const box = {
    attachmentsOf: vi.fn(async () =>
      sent.map(({ name = "Receipt.pdf", type = "application/pdf", content, size }, i) => ({
        id: `att${i}`,
        name,
        contentType: type,
        sizeBytes: size ?? content.length,
        url: `https://files.example/${i}`,
      })),
    ),
    download: vi.fn(async (url: string) => sent[Number(url.split("/").at(-1))]!.content),
  };
  return box satisfies Mailbox;
}

async function setUp() {
  const ws = await d.workspace();
  const owner = ownerOf(ws);
  const address = () => d.as(ws.owner, (tx) => receiptAddress(tx, owner));
  const change = () => d.as(ws.owner, (tx) => newReceiptAddress(tx, owner));
  await change();
  const email = async (id: string = crypto.randomUUID()) => ({ email_id: id, to: [(await address())!] });
  const kept = () =>
    d.db
      .select({ name: files.name, type: files.contentType, by: files.uploadedBy, clientId: files.clientId })
      .from(files)
      .where(eq(files.workspaceId, ws.id));
  return { ws, address, change, email, kept };
}

describe("an email with receipts", () => {
  test("keeps its photos and PDFs for the person it was sent to", async () => {
    const { ws, email, kept } = await setUp();
    const box = mailbox({ content: PDF, name: "Taxi.pdf" }, { content: photo(20_000), type: "image/jpeg", name: "" });
    expect(await takeReceipts(await email(), box)).toBe(2);
    expect(await kept()).toEqual([
      { name: "Taxi.pdf", type: "application/pdf", by: ws.owner, clientId: null },
      { name: "Receipt.jpg", type: "image/jpeg", by: ws.owner, clientId: null },
    ]);
  });

  test("is added once, however often Resend tells of it", async () => {
    const { email, kept } = await setUp();
    const same = await email("one-email");
    const box = mailbox({ content: PDF });
    await Promise.all([takeReceipts(same, box), takeReceipts(same, box)]);
    expect(await takeReceipts(same, box)).toBe(0);
    expect(await kept()).toHaveLength(1);
  });

  test("leaves out what is no receipt, whatever it says it is", async () => {
    const { email, kept } = await setUp();
    const box = mailbox(
      { content: new TextEncoder().encode("<script>alert(1)</script>"), type: "application/pdf" },
      { content: new TextEncoder().encode("MZ a program"), type: "application/octet-stream", name: "receipt.pdf" },
      { content: PDF, type: "text/html" },
      { content: photo(900), type: "image/jpeg", name: "logo.jpg" },
      { content: PDF, size: 5 * 1024 * 1024 },
      { content: PDF, type: "application/octet-stream", name: "../../etc/Real.pdf" },
    );
    expect(await takeReceipts(await email(), box)).toBe(1);
    expect(await kept()).toMatchObject([{ name: "Real.pdf", type: "application/pdf" }]);
    // What says it is a page or is too large is never even fetched.
    expect(box.download).toHaveBeenCalledTimes(4);
  });

  test("keeps ten at most", async () => {
    const { email, kept } = await setUp();
    await takeReceipts(await email(), mailbox(...Array.from({ length: 14 }, () => ({ content: PDF }))));
    expect(await kept()).toHaveLength(10);
  });
});

test("a receipt that can't be kept answers 500, and none of it reaches the server's log", async () => {
  const { email } = await setUp();
  const said = vi.spyOn(console, "error").mockImplementation(() => {});
  await d.db.execute(sql`alter table public.files add constraint refused check (name <> 'Clinic bill.pdf')`);

  // What a real mailbox would give, for the route, which reads Resend's own.
  vi.stubGlobal("fetch", async (url: string | URL) =>
    String(url).startsWith("https://api.resend.com")
      ? Response.json({
          object: "list",
          has_more: false,
          data: [
            {
              id: "a",
              filename: "Clinic bill.pdf",
              content_type: "application/pdf",
              size: PDF.length,
              download_url: "https://files.example/a",
            },
          ],
        })
      : new Response(PDF),
  );
  const response = await post(JSON.stringify({ type: "email.received", data: await email() }));
  expect(response.status).toBe(500);
  expect(said).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(said.mock.calls)).not.toContain("Clinic");
  said.mockRestore();
  await d.db.execute(sql`alter table public.files drop constraint refused`);
});

test("an address someone got hold of can't fill the workspace", async () => {
  const { email, kept } = await setUp();
  const big = new Uint8Array(4_000_000);
  big.set(PDF);
  for (let i = 0; i < 12; i++) await takeReceipts(await email(), mailbox({ content: big }));
  expect(await kept()).toHaveLength(10);
});

describe("who an email is for", () => {
  test("is found with a name around the address, in capitals, or as a copy", async () => {
    const { address, kept } = await setUp();
    const to = (await address())!.toUpperCase();
    await takeReceipts({ email_id: "named", to: [`Receipts <${to}>`] }, mailbox({ content: PDF }));
    await takeReceipts({ email_id: "copied", to: ["x@else.example"], cc: [to] }, mailbox({ content: PDF }));
    await takeReceipts({ email_id: "forwarded", to: [], received_for: [to] }, mailbox({ content: PDF }));
    expect(await kept()).toHaveLength(3);
  });

  test("an address that was changed stops at once, and nothing is fetched for it", async () => {
    const { email, change, kept } = await setUp();
    const old = await email();
    await change();
    const box = mailbox({ content: PDF });
    expect(await takeReceipts(old, box)).toBe(0);
    expect(box.attachmentsOf).not.toHaveBeenCalled();
    expect(await kept()).toEqual([]);
  });

  test("the same name at another domain, and someone who has left, get nothing", async () => {
    const { ws, address, email, kept } = await setUp();
    const box = mailbox({ content: PDF });
    const elsewhere = (await address())!.replace("receipts.example", "receipts.example.evil.example");
    expect(await takeReceipts({ email_id: "a", to: [elsewhere] }, box)).toBe(0);
    const last = await email();
    await d.join(ws.id, "owner");
    await d.db.delete(memberships).where(eq(memberships.userId, ws.owner));
    expect(await takeReceipts(last, box)).toBe(0);
    expect(await kept()).toEqual([]);
  });
});

describe("a message from Resend", () => {
  const body = JSON.stringify({ type: "email.received", data: { email_id: "e1", to: ["a@receipts.example"] } });
  test("is read when it is signed now", async () => {
    expect(receivedEmail(readReceiptEvent(body, new Headers(signed(body))))).toMatchObject({ email_id: "e1" });
    expect((await post(body)).status).toBe(204);
  });

  test.each([
    ["has no signature", {}],
    ["is signed with another key", signed(body, Date.now(), Buffer.from("other").toString("base64"))],
    ["was changed after it was signed", signed(body.replace("e1", "e2"))],
    ["is ten minutes old", signed(body, Date.now() - 600_000)],
    ["is from ten minutes ahead", signed(body, Date.now() + 600_000)],
  ])("is refused when it %s", async (_, headers) => {
    expect((await post(body, headers as Record<string, string>)).status).toBe(401);
  });

  test("about something else is let go", async () => {
    const other = JSON.stringify({ type: "email.sent", data: {} });
    expect((await post(other)).status).toBe(204);
  });

  test("is not taken at all until it is set up", async () => {
    vi.stubEnv("RECEIPTS_DOMAIN", "");
    expect((await post(body)).status).toBe(404);
  });
});

test("an attachment is read up to 4 MB, and only over a secure address", async () => {
  vi.stubGlobal("fetch", async (url: string) => new Response(new Uint8Array(url.endsWith("large") ? 5_000_000 : 5)));
  expect(await download("https://files.example/small")).toHaveLength(5);
  expect(await download("https://files.example/large")).toBeNull();
  await expect(download("http://files.example/small")).rejects.toThrow(/isn't secure/);
});
