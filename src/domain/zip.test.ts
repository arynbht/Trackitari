import { expect, it } from "vitest";
import { pathGiver, zip } from "./zip";

/** Reads a zip back by its list at the end, as the programs that open one do. */
function unzipped(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer);
  const text = (at: number, length: number) => new TextDecoder().decode(bytes.subarray(at, at + length));
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  let at = view.getUint32(end + 16, true);
  return Array.from({ length: view.getUint16(end + 10, true) }, () => {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const [crc, size, nameLength] = [
      view.getUint32(at + 16, true),
      view.getUint32(at + 24, true),
      view.getUint16(at + 28, true),
    ];
    const [day, start, name] = [
      view.getUint16(at + 14, true),
      view.getUint32(at + 42, true),
      text(at + 46, nameLength),
    ];
    at += 46 + nameLength;
    expect(view.getUint32(start, true)).toBe(0x04034b50);
    expect(text(start + 30, nameLength)).toBe(name);
    return { name, day, crc, content: text(start + 30 + nameLength, size) };
  });
}

it("holds every file whole, with its name in any language and the day it was made", () => {
  const day = ((2026 - 1980) << 9) | (12 << 5) | 9;
  const files = unzipped(
    zip(
      [
        ["Numbers.csv", "123456789"],
        ["Files/Zoë.txt", new Uint8Array([104, 105])],
      ],
      "2026-12-09",
    ),
  );
  // The check every zip program knows for these nine digits.
  expect(files[0]).toEqual({ name: "Numbers.csv", day, crc: 0xcbf43926, content: "123456789" });
  expect(files[1]).toMatchObject({ name: "Files/Zoë.txt", day, content: "hi" });
  expect(unzipped(zip([], "2026-12-09"))).toEqual([]);
});

it("gives every file its own path, in no folder but its own", () => {
  const pathFor = pathGiver();
  expect(pathFor(["Files", "Harbor"], "Plan.pdf")).toBe("Files/Harbor/Plan.pdf");
  expect(pathFor(["Files", "Harbor"], "plan.PDF")).toBe("Files/Harbor/plan 2.PDF");
  expect(pathFor(["Files", "Marsh"], "Plan.pdf")).toBe("Files/Marsh/Plan.pdf");
  expect(pathFor(["Files", "../.."], "../../a:b?.txt")).toBe("Files/File/a b .txt");
  expect(pathFor(["Files", "Inc."], "...")).toBe("Files/Inc/File");
});

it("gives a file a name that Windows, macOS and Linux all take", () => {
  const pathFor = pathGiver();
  expect(pathFor(["Files", "Con"], "nul.pdf")).toBe("Files/Con_/nul_.pdf");
  expect(pathFor(["Files", "Com1 "], "Console.pdf")).toBe("Files/Com1_/Console.pdf");
  // The same word, once with é as one letter and once as an e and its accent.
  expect(pathFor(["Files"], "Caf\u00e9.pdf")).toBe("Files/Caf\u00e9.pdf");
  expect(pathFor(["Files"], "Cafe\u0301.pdf")).toBe("Files/Caf\u00e9 2.pdf");
});

it("shortens a long name to what every computer can hold, and keeps its ending and whole letters", () => {
  const pathFor = pathGiver();
  for (const letter of ["a", "漢", "😀"]) {
    const name = pathFor([], `1${letter.repeat(300)}.pdf`);
    expect(name).toMatch(/\.pdf$/);
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(200);
    expect(name.isWellFormed()).toBe(true);
    expect(pathFor([], `1${letter.repeat(300)}.pdf`)).toBe(name.replace(".pdf", " 2.pdf"));
  }
});
