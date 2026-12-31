/** What one save can carry, with a little left for the rest of the form. */
const MOST_BYTES = 4 * 1024 * 1024 - 50_000;
/** A receipt can still be read well at this size. */
const LONGEST_SIDE = 2200;
const SMALL_ENOUGH = 1_500_000;

/** A photo from a phone, made smaller when it is large. Anything else comes back as it was. */
async function shrink(file: File): Promise<File> {
  if (file.size <= SMALL_ENOUGH || !file.type.startsWith("image/")) return file;
  try {
    const picture = await createImageBitmap(file);
    const scale = Math.min(1, LONGEST_SIDE / Math.max(picture.width, picture.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(picture.width * scale);
    canvas.height = Math.round(picture.height * scale);
    canvas.getContext("2d")?.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const smaller = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
    if (!smaller || smaller.size >= file.size) return file;
    return new File([smaller], file.name.replace(/\.\w+$/, "") + ".jpg", { type: smaller.type });
  } catch {
    // A kind of photo this browser can't draw.
    return file;
  }
}

/** The receipt ready to send, or null when it is too large and can't be made smaller. */
export async function fitReceipt(file: File): Promise<File | null> {
  const fitted = await shrink(file);
  return fitted.size > MOST_BYTES ? null : fitted;
}

export const TOO_LARGE = "That file is over 4 MB. Make it smaller first, or take a photo of it.";
