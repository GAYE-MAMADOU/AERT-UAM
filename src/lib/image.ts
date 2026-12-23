// Réduit la capture avant envoi : envoi plus rapide sur mobile et moins de stockage.
// Redessiner l'image retire aussi tout contenu caché dans le fichier d'origine.
export async function compressImage(file: File): Promise<File> {
  if (!["image/jpeg", "image/png"].includes(file.type) || file.size > 15 * 1024 * 1024) {
    throw new Error("Choisis une image JPG ou PNG de moins de 15 Mo.");
  }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.85));
  if (!blob) throw new Error("Image illisible.");
  return new File([blob], "preuve.jpg", { type: "image/jpeg" });
}
