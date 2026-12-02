export async function prepareProfilePhoto(file: File): Promise<Blob> {
  if (file.size > 15 * 1024 * 1024) throw Error("Choose a photo under 15 MB.");
  if (file.type && !["image/jpeg", "image/png", "image/webp", "image/avif", "image/heic", "image/heif", "image/gif"].includes(file.type))
    throw Error("Choose a photo in a supported image format.");

  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => { throw Error("Could not open this photo. Try a JPG or PNG."); });
    const size = Math.min(image.naturalWidth, image.naturalHeight);
    if (!size) throw Error("Could not open this photo.");

    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw Error("Could not prepare this photo.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, 256, 256);
    context.drawImage(image, (image.naturalWidth - size) / 2, (image.naturalHeight - size) / 2, size, size, 0, 0, 256, 256);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => {
        if (blob) resolve(blob);
        else reject(Error("Could not prepare this photo."));
      }, "image/jpeg", 0.86);
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
