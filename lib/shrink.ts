/** Shrinks a phone photo before upload. Redrawing it also strips the hidden location data. */
export async function shrink(file: File, longest = 1400): Promise<Blob> {
  const img = new Image();
  img.src = URL.createObjectURL(file);
  try {
    await img.decode();
    const scale = Math.min(1, longest / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("no image"))), "image/jpeg", 0.78));
  } finally {
    URL.revokeObjectURL(img.src);
  }
}
