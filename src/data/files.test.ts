import { beforeEach, expect, it } from "vitest";
import { MOST_BYTES } from "@/domain/file-kind";
import { atWork, ME, only, toldWhy } from "../../test/at-work";
import { listExpenses, saveExpense } from "./expenses";
import { deleteFile, filesOf, keepFile, openFile, putReceipt } from "./files";

const NOW = new Date("2026-12-09T12:00:00Z");
const PDF = new TextEncoder().encode("%PDF-1.7");

let work: Awaited<ReturnType<typeof atWork>>;
beforeEach(async () => {
  work = await atWork();
});

const keep = (bytes: Uint8Array, name = "Logo.bin", projectId?: string) =>
  work.run((tx) => keepFile(tx, { clientId: work.clientId, projectId }, { name, bytes }, NOW));
const about = (projectId?: string) => work.run((tx) => filesOf(tx, ME, { clientId: work.clientId, projectId }));
const open = (id: string) => work.run((tx) => openFile(tx, id));

it("a file comes back exactly as it went in", async () => {
  const id = await keep(Uint8Array.of(0, 255, 10, 13));
  expect(await open(id)).toEqual({ name: "Logo.bin", bytes: Uint8Array.of(0, 255, 10, 13) });
  expect(await about()).toEqual([{ id, name: "Logo.bin", bytes: 4, day: "2026-12-09" }]);
});

it("a project's files are listed on the project, and the client's on the client", async () => {
  await keep(PDF, "Agreement.pdf");
  await keep(PDF, "Plan.pdf", work.projectId);
  expect((await about()).map((file) => file.name)).toEqual(["Agreement.pdf"]);
  expect((await about(work.projectId)).map((file) => file.name)).toEqual(["Plan.pdf"]);
});

it("an empty or a huge file is refused in words, and one that is gone says so", async () => {
  expect(await toldWhy(keep(new Uint8Array()))).toMatch(/empty/);
  expect(await toldWhy(keep(new Uint8Array(MOST_BYTES + 1)))).toMatch(/over 10 MB/);
  const id = await keep(PDF);
  await work.run((tx) => deleteFile(tx, id));
  expect(await toldWhy(open(id))).toMatch(/isn't there/);
  expect(await toldWhy(work.run((tx) => deleteFile(tx, id)))).toMatch(/isn't there/);
});

it("a receipt is a picture or a PDF, and a new one takes the place of the old", async () => {
  const id = await work.run((tx) =>
    saveExpense(
      tx,
      ME,
      {
        ...{ id: null, day: "2026-12-04", description: "Train", category: "travel", clientId: null, projectId: null },
        ...{ billable: false, markupBasisPoints: 0, cost: { amountCents: 4_500 } },
      },
      NOW,
    ),
  );
  const put = (name: string, bytes: Uint8Array) => work.run((tx) => putReceipt(tx, id, { name, bytes }, NOW));
  const receipt = async () =>
    only(await work.run((tx) => listExpenses(tx, { from: "2026-12-01", to: "2026-12-31" }))).receipt?.name;
  await put("One.pdf", PDF);
  expect(await toldWhy(put("Page.html", new TextEncoder().encode("<!doctype html>")))).toMatch(/picture or a PDF/);
  expect(await receipt()).toBe("One.pdf");
  await put("Two.pdf", PDF);
  expect(await receipt()).toBe("Two.pdf");
  expect(await toldWhy(work.run((tx) => putReceipt(tx, "gone", { name: "a", bytes: PDF }, NOW)))).toMatch(
    /isn't there/,
  );
});
