// Browser-only: shrinks a camera photo before upload. Re-encoding through a
// canvas also drops EXIF data (location, original timestamp); the database
// records the upload time itself.

const MAX_SIDE = 1600;
const QUALITY = 0.8;

export async function compressPhoto(file: File): Promise<Blob> {
  const image = await loadImage(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const width = Math.round(image.width * scale);
  const height = Math.round(image.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is not supported");
  context.drawImage(image.source, 0, 0, width, height);
  image.release();

  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Photo encoding failed"))),
      "image/jpeg",
      QUALITY,
    ),
  );
}

type Loaded = { source: CanvasImageSource; width: number; height: number; release: () => void };

async function loadImage(file: File): Promise<Loaded> {
  if ("createImageBitmap" in window) {
    // Applies the camera's EXIF orientation so portrait photos stay upright.
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  await img.decode();
  return {
    source: img,
    width: img.naturalWidth,
    height: img.naturalHeight,
    release: () => URL.revokeObjectURL(url),
  };
}
