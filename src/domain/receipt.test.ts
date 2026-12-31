import { expect, test } from "vitest";
import { receiptType } from "./receipt";

const bytes = (...parts: (string | number)[]) =>
  Uint8Array.from(parts.flatMap((part) => (typeof part === "number" ? [part] : [...part].map((c) => c.charCodeAt(0)))));

test.each([
  ["a PDF", bytes("%PDF-1.7"), "application/pdf"],
  ["a JPEG photo", bytes(0xff, 0xd8, 0xff, 0xe0), "image/jpeg"],
  ["a PNG", bytes(0x89, "PNG\r\n", 0x1a, "\n"), "image/png"],
  ["a WebP", bytes("RIFF", 0, 0, 0, 0, "WEBP"), "image/webp"],
  ["a photo from an iPhone", bytes(0, 0, 0, 24, "ftypheic"), "image/heic"],
])("%s is told by how it starts", (_, file, contentType) => {
  expect(receiptType(file)?.contentType).toBe(contentType);
});

test.each([
  ["a web page", bytes("<!doctype html>")],
  ["a drawing that can carry a script", bytes("<svg onload=alert(1)>")],
  ["a program", bytes("MZ", 0x90, 0)],
  ["a video", bytes(0, 0, 0, 24, "ftypisom")],
  ["nothing", bytes()],
])("%s is not a receipt", (_, file) => {
  expect(receiptType(file)).toBeNull();
});
