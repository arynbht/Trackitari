import { accountsCsv, accountsRows } from "@/data/reports/accounts";
import { messageFrom, report, type Result } from "@/data/refusal";
import { loadSettings } from "@/data/settings";
import type { Period } from "@/domain/period";
import { sheetCsv, type Sheet } from "@/domain/sheet";
import { localDate } from "@/domain/time";
import { app, read } from "@/ui/app";
import { paperFonts } from "../money/invoice-actions";

/** Saves a file the work makes, and says where it went. */
async function save(name: string, make: () => Promise<Uint8Array>): Promise<Result<string>> {
  try {
    return { ok: true, data: await app().saveFile(name, await make()) };
  } catch (error) {
    const message = messageFrom(error);
    if (!message) report(error);
    return { ok: false, error: message ?? "The file didn't save. Try again." };
  }
}

const bytes = (text: string) => new TextEncoder().encode(text);

export const saveCsv = (sheet: Sheet) => save(`${sheet.file}.csv`, async () => bytes(sheetCsv(sheet)));

/** The drawing is loaded only when a PDF is asked for, so the app doesn't start slower. */
export const savePdf = (sheet: Sheet) =>
  save(`${sheet.file}.pdf`, async () => {
    const [{ reportPdf }, fonts, business] = await Promise.all([
      import("@/work/report-pdf"),
      paperFonts(),
      read((tx) => loadSettings(tx)),
    ]);
    const from = { name: business.name.trim() || business.person.trim(), address: business.address };
    return reportPdf(sheet, from, fonts);
  });

export const saveAccounts = ({ from, to }: Period) =>
  save(`Accounts ${from} to ${to}.csv`, async () =>
    bytes(accountsCsv(await read((tx, me, now) => accountsRows(tx, { from, to }, localDate(now, me.timezone))))),
  );
