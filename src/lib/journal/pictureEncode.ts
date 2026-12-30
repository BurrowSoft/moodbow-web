// The browser side of adding a picture (035): the chosen file is decoded (the photo's orientation
// applied) and drawn onto a canvas twice, at most 1,600 px and 400 px on the longest side, each
// encoded afresh as JPEG. Only pixels survive: no EXIF, no GPS, no camera serial (a canvas has
// none to write). A motion photo gives its still frame (the browser decodes the image, not the
// video). A file the browser can't decode (HEIC on most desktops) gives null.
import { fitWithin, PICTURES } from "./pictures";

export type EncodedPicture = { full: Blob; thumb: Blob; width: number; height: number };

// [aim]: the first quality that gets under it is taken. Leaves, sand, a crowd: over it at the lowest
// quality too, and then that one rather than a smaller, blurred picture.
async function draw(bitmap: ImageBitmap, side: number, qualities: readonly number[], aim: number): Promise<{ blob: Blob; width: number; height: number } | null> {
  const size = fitWithin(bitmap.width, bitmap.height, side);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(bitmap, 0, 0, size.width, size.height);
  let last: Blob | null = null;
  for (const q of qualities) {
    last = await new Promise<Blob | null>((done) => canvas.toBlob((b) => done(b), "image/jpeg", q));
    if (last && last.size <= aim) break;
  }
  return last && last.size <= PICTURES.fileMax - 256 * 1024 ? { blob: last, ...size } : null;
}

export async function encodeForUpload(file: Blob): Promise<EncodedPicture | null> {
  if (!file.type.startsWith("image/")) return null;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return null;
  }
  try {
    const full = await draw(bitmap, PICTURES.fullSide, PICTURES.qualities, PICTURES.fullAim);
    const thumb = await draw(bitmap, PICTURES.thumbSide, [0.8], PICTURES.fullAim);
    if (!full || !thumb) return null;
    return { full: full.blob, thumb: thumb.blob, width: full.width, height: full.height };
  } finally {
    bitmap.close();
  }
}
