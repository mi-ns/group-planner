"use client";

import { useEffect, useRef, useState } from "react";
import { prepareImage } from "@/lib/prepare-image";

export default function AvatarCropper({ file, onApply, onCancel }: { file: File; onApply: (image: string) => void; onCancel: () => void }) {
  const [source, setSource] = useState("");
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [crop, setCrop] = useState({ x: 0.5, y: 0.5, zoom: 1 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; cropX: number; cropY: number } | null>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSource(url); setCrop({ x: 0.5, y: 0.5, zoom: 1 }); setDimensions({ width: 0, height: 0 }); setError("");
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const side = Math.min(dimensions.width, dimensions.height) / crop.zoom;
  const width = side ? dimensions.width / side : 1;
  const height = side ? dimensions.height / side : 1;
  const clamp = (value: number) => Math.max(0, Math.min(1, value));
  return <section className="avatar-crop-editor" aria-label="프로필 사진 자르기">
    <strong>사진 위치 조정</strong><p>사진을 움직이거나 확대해 원 안에 맞춰 주세요.</p>
    <div ref={frame} className="avatar-crop-frame" onPointerDown={e => { if (!side) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, cropX: crop.x, cropY: crop.y }; }} onPointerMove={e => {
      if (!drag.current || !frame.current) return;
      const size = frame.current.getBoundingClientRect().width;
      const start = drag.current;
      setCrop(current => ({ ...current, x: width > 1 ? clamp(start.cropX - (e.clientX - start.x) / (size * (width - 1))) : current.x, y: height > 1 ? clamp(start.cropY - (e.clientY - start.y) / (size * (height - 1))) : current.y }));
    }} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
      {source && <img src={source} alt="자를 사진 미리보기" draggable={false} onLoad={e => setDimensions({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })} onError={() => setError("이미지를 읽지 못했습니다. 다른 사진을 선택해 주세요.")} style={{ width: `${width * 100}%`, height: `${height * 100}%`, left: `${-crop.x * (width - 1) * 100}%`, top: `${-crop.y * (height - 1) * 100}%` }}/>}<span className="avatar-crop-mask"/>
    </div>
    <label>확대<input type="range" min="1" max="4" step="0.05" value={crop.zoom} onChange={e => setCrop(current => ({ ...current, zoom: Number(e.target.value) }))}/></label>
    <label>좌우 위치<input type="range" min="0" max="1" step="0.01" value={crop.x} disabled={width <= 1} onChange={e => setCrop(current => ({ ...current, x: Number(e.target.value) }))}/></label>
    <label>상하 위치<input type="range" min="0" max="1" step="0.01" value={crop.y} disabled={height <= 1} onChange={e => setCrop(current => ({ ...current, y: Number(e.target.value) }))}/></label>
    {error && <p role="alert">{error}</p>}
    <div className="avatar-crop-actions"><button type="button" onClick={onCancel} disabled={busy}>취소</button><button type="button" className="primary-button" disabled={busy || !side || !!error} onClick={async () => { setBusy(true); try { onApply(await prepareImage(file, 128, crop)); } catch (cause) { setError(cause instanceof Error ? cause.message : "이미지를 처리하지 못했습니다."); } finally { setBusy(false); } }}>{busy ? "적용 중…" : "이 위치로 적용"}</button></div>
  </section>;
}
