export async function prepareActivityImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.size > 10_000_000) throw new Error("10MB 이하의 사진을 선택해 주세요.");
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("사진을 읽지 못했습니다."));
      element.src = url;
    });
    const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("사진을 처리하지 못했습니다.");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const encode = (type: string, quality: number) => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality));
    let blob = await encode("image/webp", 0.78);
    let type = "image/webp";
    if (!blob || blob.type !== type) { type = "image/jpeg"; blob = await encode(type, 0.75); }
    if (!blob || blob.size > 1_000_000) throw new Error("사진이 큽니다. 더 작은 사진을 선택해 주세요.");
    return new File([blob], `activity.${type === "image/webp" ? "webp" : "jpg"}`, { type });
  } finally { URL.revokeObjectURL(url); }
}
