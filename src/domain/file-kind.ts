/** The most one file may hold. The database checks the same. */
export const MOST_BYTES = 10 * 1024 * 1024;
export const TOO_LARGE = "That file is over 10 MB. Make it smaller first.";

const text = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));

/** How iPhones and newer cameras mark their photos. */
const HEIF = ["heic", "heix", "heim", "heis", "hevc", "mif1", "msf1", "avif"];

export type FileKind = "pdf" | "jpeg" | "png" | "webp" | "heic";

const KINDS: [kind: FileKind, test: (bytes: Uint8Array) => boolean][] = [
  ["pdf", (bytes) => text(bytes, 0, 5) === "%PDF-"],
  ["jpeg", (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff],
  ["png", (bytes) => text(bytes, 0, 8) === "\u0089PNG\r\n\u001a\n"],
  ["webp", (bytes) => text(bytes, 0, 4) === "RIFF" && text(bytes, 8, 12) === "WEBP"],
  ["heic", (bytes) => text(bytes, 4, 8) === "ftyp" && HEIF.includes(text(bytes, 8, 12))],
];

/** What a file really is, told by how it starts and not by what it is called. Null when it is no photo and no PDF. */
export const kindOf = (bytes: Uint8Array): FileKind | null => KINDS.find(([, test]) => test(bytes))?.[0] ?? null;

/** The kinds the window can draw. */
export const canBeShown = (kind: FileKind | null): kind is "jpeg" | "png" | "webp" =>
  kind === "jpeg" || kind === "png" || kind === "webp";

/** The name without folders or control characters, and short enough to keep. Its ending stays. */
export function tidyName(name: string): string {
  const last = name.split(/[\\/]/).at(-1) ?? "";
  const clean = last.replace(/\p{Cc}/gu, "").trim() || "File";
  if (clean.length <= 200) return clean;
  const ending = /\.[^.]{1,12}$/.exec(clean)?.[0] ?? "";
  return clean.slice(0, 200 - ending.length) + ending;
}
