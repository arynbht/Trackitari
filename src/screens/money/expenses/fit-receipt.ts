/** A receipt can still be read well when it is this long, or this wide when it is a long strip. */
const LONG_SIDE = 2200;
const SHORT_SIDE = 1200;
/** A window draws nothing at all on a canvas much longer than this. */
const MOST_DRAWN = 8192;
const SMALL_ENOUGH = 1_500_000;

/** A photo from a phone, made smaller when it is large. Anything else comes back as it was. */
export async function fitReceipt(file: File): Promise<File> {
  if (file.size <= SMALL_ENOUGH || !file.type.startsWith("image/")) return file;
  try {
    const picture = await createImageBitmap(file);
    const { width, height } = picture;
    const scale = Math.min(1, Math.max(LONG_SIDE / Math.max(width, height), SHORT_SIDE / Math.min(width, height)));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const context = canvas.getContext("2d");
    if (!context || Math.max(canvas.width, canvas.height) > MOST_DRAWN) return file;
    // A JPEG has no see-through parts, and would make them black.
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const smaller = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
    if (!smaller || smaller.size >= file.size) return file;
    return new File([smaller], `${file.name.replace(/\.\w+$/, "")}.jpg`, { type: smaller.type });
  } catch {
    // A kind of photo this window can't draw, which is kept as it is.
    return file;
  }
}
