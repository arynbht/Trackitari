import { expect, test } from "vitest";
import { fromHex, toBase64, toHex } from "./bytes";

const every = Uint8Array.from({ length: 60_000 }, (_, i) => i % 256);

test("every byte comes back as it was, in a file longer than one part", () => {
  expect(toHex(Uint8Array.of(0, 15, 255))).toBe("000fff");
  expect(fromHex("000FFF")).toEqual(Uint8Array.of(0, 15, 255));
  expect(fromHex(toHex(every))).toEqual(every);
  expect(toBase64(every)).toBe(Buffer.from(every).toString("base64"));
});
