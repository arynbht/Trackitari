/** A receipt can still be read well at this size. */
const LONGEST_SIDE = 2200;
const SMALL_ENOUGH = 1_500_000;

/** A photo from a phone, made smaller when it is large. Anything else comes back as it was. */
export async function fitReceipt(file: File): Promise<File> {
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
    return new File([smaller], `${file.name.replace(/\.\w+$/, "")}.jpg`, { type: smaller.type });
  } catch {
    // A kind of photo this window can't draw, which is kept as it is.
    return file;
  }
}
