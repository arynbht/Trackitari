import { expect, test } from "vitest";
import { canBeShown, kindOf, tidyName } from "./file-kind";

const bytes = (...parts: (string | number)[]) =>
  Uint8Array.from(parts.flatMap((part) => (typeof part === "number" ? [part] : [...part].map((c) => c.charCodeAt(0)))));

test.each([
  ["a PDF", bytes("%PDF-1.7"), "pdf", false],
  ["a JPEG photo", bytes(0xff, 0xd8, 0xff, 0xe0), "jpeg", true],
  ["a PNG", bytes(0x89, "PNG\r\n", 0x1a, "\n"), "png", true],
  ["a WebP", bytes("RIFF", 0, 0, 0, 0, "WEBP"), "webp", true],
  ["a photo from an iPhone", bytes(0, 0, 0, 24, "ftypheic"), "heic", false],
])("%s is told by how it starts", (_, file, kind, shown) => {
  expect(kindOf(file)).toBe(kind);
  expect(canBeShown(kindOf(file))).toBe(shown);
});

test.each([
  ["a web page", bytes("<!doctype html>")],
  ["a drawing that can carry a script", bytes("<svg onload=alert(1)>")],
  ["a program", bytes("MZ", 0x90, 0)],
  ["a video", bytes(0, 0, 0, 24, "ftypisom")],
  ["nothing", bytes()],
])("%s is no photo and no PDF", (_, file) => {
  expect(kindOf(file)).toBeNull();
});

test("a name can't carry a folder or a line break, and keeps its ending", () => {
  expect(tidyName("C:\\work\\a\r\nb.pdf")).toBe("ab.pdf");
  expect(tidyName("../../etc/passwd")).toBe("passwd");
  expect(tidyName(`${"a".repeat(300)}.pdf`)).toMatch(/^a{196}\.pdf$/);
  expect(tidyName("\n")).toBe("File");
});
