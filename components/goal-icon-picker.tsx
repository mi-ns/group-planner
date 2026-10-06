"use client";

import { ImagePlus } from "lucide-react";
import GoalIcon, { goalIconChoices } from "@/components/goal-icon";
import { prepareImage } from "@/lib/prepare-image";

export default function GoalIconPicker({ title, value, onChange, onError }: { title: string; value: string; onChange: (value: string) => void; onError: (message: string) => void }) {
  return <fieldset className="goal-icon-picker"><legend>목표 아이콘</legend><div className="goal-icon-options">
    {goalIconChoices.map(choice => <button type="button" key={choice.value} className={value === choice.value ? "selected" : ""} aria-pressed={value === choice.value} title={choice.label} onClick={() => onChange(choice.value)}><GoalIcon title={title} icon={choice.value}/><span>{choice.label}</span></button>)}
    <label className={value.startsWith("data:image/") ? "selected" : ""}><span className="goal-visual">{value.startsWith("data:image/") ? <img src={value} alt=""/> : <ImagePlus size={24}/>}</span><span>내 이미지</span><input type="file" accept="image/*" aria-label="목표 아이콘 이미지 선택" onChange={async event => { const file = event.target.files?.[0]; if (!file) return; try { onChange(await prepareImage(file, 96)); onError(""); } catch (cause) { onError(cause instanceof Error ? cause.message : "이미지를 읽지 못했습니다."); } event.target.value = ""; }}/></label>
  </div><p className="form-hint">목표 이름에 맞춰 자동 선택하거나 직접 아이콘을 지정할 수 있습니다.</p></fieldset>;
}
