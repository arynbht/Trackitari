/** One zip of many files, kept as they are and not squeezed. Any computer can open it. */

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let bit = 0; bit < 8; bit++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Numbers as a zip holds them, smallest byte first: [value, how many bytes]. */
function fields(...numbers: [value: number, size: 2 | 4][]): Uint8Array {
  return Uint8Array.from(
    numbers.flatMap(([value, size]) => Array.from({ length: size }, (_, i) => (value >>> (8 * i)) & 0xff)),
  );
}

function joined(parts: Uint8Array[]): Uint8Array {
  const whole = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
}

const VERSION = 20;
/** Says that the names are written in UTF-8. */
const UTF_8 = 0x0800;

/** A day after 1980, which is when days begin in a zip. */
function dayInZip(date: string): number {
  const [year = 1980, month = 1, day = 1] = date.split("-").map(Number);
  return ((year - 1980) << 9) | (month << 5) | day;
}

export type ZipFile = [path: string, content: Uint8Array | string];

/** `files` are written in this order, all with the one date. A path such as "Files/Plan.pdf" makes the folder. */
export function zip(files: ZipFile[], date: string): Uint8Array {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (const [path, content] of files) {
    const name = encoder.encode(path);
    const bytes = typeof content === "string" ? encoder.encode(content) : content;
    const about: [number, 2 | 4][] = [
      [VERSION, 2],
      [UTF_8, 2],
      [0, 2], // kept as it is
      [0, 2], // time
      [dayInZip(date), 2],
      [crc32(bytes), 4],
      [bytes.length, 4],
      [bytes.length, 4],
      [name.length, 2],
      [0, 2], // extra
    ];
    const head = fields([0x04034b50, 4], ...about);
    parts.push(head, name, bytes);
    directory.push(
      // Comment, disk, and the two kinds of file marks are all empty.
      fields([0x02014b50, 4], [VERSION, 2], ...about, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]),
      name,
    );
    offset += head.length + name.length + bytes.length;
  }
  const listed = joined(directory);
  const count = files.length;
  const end = fields([0x06054b50, 4], [0, 2], [0, 2], [count, 2], [count, 2], [listed.length, 4], [offset, 4], [0, 2]);
  return joined([...parts, listed, end]);
}

const ENDING = /\.[^. ]{1,12}$/;
/** Windows keeps these for itself, whatever ending they have. */
const KEPT_BY_WINDOWS = /^(con|prn|aux|nul|com[\d¹²³]|lpt[\d¹²³])(?= *(\.|$))/i;
/** A name holds 255 bytes on most computers, and one letter can be four of them. */
const MOST_BYTES = 200;
const MOST_LETTERS = 120;

function shortened(name: string): string {
  const ending = ENDING.exec(name)?.[0] ?? "";
  const letters = [...name.slice(0, name.length - ending.length)].slice(0, MOST_LETTERS);
  const encoder = new TextEncoder();
  while (encoder.encode(letters.join("") + ending).length > MOST_BYTES) letters.pop();
  return letters.join("") + ending;
}

/** A name Windows, macOS and Linux all take for a file or a folder. */
function plainName(name: string): string {
  const clean = name
    .normalize("NFC")
    .replace(/[\p{Cc}<>:"/\\|?*]+/gu, " ")
    .replace(/\s+/g, " ");
  const short = shortened(clean)
    .trim()
    .replace(/^[. ]+|[. ]+$/g, "")
    .replace(KEPT_BY_WINDOWS, "$1_");
  return short || "File";
}

/** Gives each file a path of its own: a second "Plan.pdf" in the same folder is "Plan 2.pdf". */
export function pathGiver() {
  const taken = new Set<string>();
  return (folders: string[], name: string): string => {
    const folder = folders.map((one) => `${plainName(one)}/`).join("");
    const clean = plainName(name);
    const ending = ENDING.exec(clean)?.[0] ?? "";
    const stem = clean.slice(0, clean.length - ending.length);
    for (let n = 1; ; n++) {
      const path = `${folder}${stem}${n === 1 ? "" : ` ${n}`}${ending}`;
      // Two names that differ only in their capitals are one file on most computers.
      if (taken.has(path.toLowerCase())) continue;
      taken.add(path.toLowerCase());
      return path;
    }
  };
}
