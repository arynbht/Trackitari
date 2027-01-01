const PAIRS = Array.from({ length: 256 }, (_, byte) => byte.toString(16).padStart(2, "0"));
/** Divides by three, so that the parts of base64 join up. */
const PART = 24_576;

function inParts(bytes: Uint8Array, write: (part: Uint8Array) => string): string {
  const parts: string[] = [];
  for (let at = 0; at < bytes.length; at += PART) parts.push(write(bytes.subarray(at, at + PART)));
  return parts.join("");
}

export const toHex = (bytes: Uint8Array): string =>
  inParts(bytes, (part) => Array.from(part, (byte) => PAIRS[byte]).join(""));

export function fromHex(hex: string): Uint8Array {
  const digit = (at: number) => parseInt(hex.charAt(at), 16);
  return Uint8Array.from({ length: hex.length / 2 }, (_, i) => digit(i * 2) * 16 + digit(i * 2 + 1));
}

export const toBase64 = (bytes: Uint8Array): string => btoa(inParts(bytes, (part) => String.fromCharCode(...part)));
