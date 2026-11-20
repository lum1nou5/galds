// Shrinks a phone photo to Claude's sweet spot (≤1568 px on the long edge) as a JPEG.
export async function photoToJpeg(file, max = 1568) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
  return { preview: dataUrl, image: dataUrl.slice(dataUrl.indexOf(",") + 1) };
}
