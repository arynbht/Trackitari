export type ReceiptType = { contentType: string; ending: string };

const text = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));

/** How iPhones and newer cameras mark their photos. */
const HEIF = ["heic", "heix", "heim", "heis", "hevc", "mif1", "msf1", "avif"];

/** Every kind of file a receipt can be, told by how it starts and not by what it is called. */
const KINDS: [test: (bytes: Uint8Array) => boolean, type: ReceiptType][] = [
  [(bytes) => text(bytes, 0, 5) === "%PDF-", { contentType: "application/pdf", ending: ".pdf" }],
  [
    (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
    { contentType: "image/jpeg", ending: ".jpg" },
  ],
  [(bytes) => text(bytes, 0, 8) === "\u0089PNG\r\n\u001a\n", { contentType: "image/png", ending: ".png" }],
  [
    (bytes) => text(bytes, 0, 4) === "RIFF" && text(bytes, 8, 12) === "WEBP",
    { contentType: "image/webp", ending: ".webp" },
  ],
  [
    (bytes) => text(bytes, 4, 8) === "ftyp" && HEIF.includes(text(bytes, 8, 12)),
    { contentType: "image/heic", ending: ".heic" },
  ],
];

/** What a file really is, or null when it is no photo and no PDF. */
export const receiptType = (bytes: Uint8Array): ReceiptType | null => KINDS.find(([test]) => test(bytes))?.[1] ?? null;
