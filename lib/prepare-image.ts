export async function prepareImage(file: File, size: number, crop = { x: 0.5, y: 0.5, zoom: 1 }): Promise<string> {
  if (!file.type.startsWith("image/") || file.size > 5_000_000) throw new Error("5MB 이하의 이미지 파일을 선택해 주세요.");
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("이미지를 읽지 못했습니다."));
      element.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("이미지를 처리하지 못했습니다.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size, size);
    const side = Math.min(image.naturalWidth, image.naturalHeight) / Math.max(1, Math.min(4, crop.zoom));
    const x = Math.max(0, Math.min(1, crop.x)) * (image.naturalWidth - side);
    const y = Math.max(0, Math.min(1, crop.y)) * (image.naturalHeight - side);
    ctx.drawImage(image, x, y, side, side, 0, 0, size, size);
    let data = canvas.toDataURL("image/webp", 0.72);
    if (!data.startsWith("data:image/webp")) data = canvas.toDataURL("image/jpeg", 0.72);
    if (data.length > 90_000) throw new Error("이미지 용량이 큽니다. 다른 사진을 선택해 주세요.");
    return data;
  } finally { URL.revokeObjectURL(url); }
}
