"use client";

import { useEffect, useState } from "react";

export const characterAvatars = {
  fox: { label: "여우", image: "/avatar-fox-original.webp" },
  penguin: { label: "펭귄", image: "/avatar-penguin-original.webp" },
  bear: { label: "곰", image: "/avatar-bear-original.webp" },
  rabbit: { label: "토끼", image: "/avatar-rabbit-original.webp" },
  cat: { label: "고양이", image: "/avatar-cat-original.webp" },
  dog: { label: "강아지", image: "/avatar-dog-original.webp" },
  otter: { label: "수달", image: "/avatar-otter-original.webp" },
} as const;

export default function ProfileAvatar({ name, avatar, className = "" }: { name: string; avatar?: string | null; className?: string }) {
  const [failed, setFailed] = useState(false);
  // Previously saved character selections use the new dog on every surface.
  const selected = avatar === "snoopy" ? "dog" : avatar;
  const image = selected && selected in characterAvatars ? characterAvatars[selected as keyof typeof characterAvatars].image : selected === "initials" ? null : selected;
  useEffect(() => setFailed(false), [image]);
  return <span className={className} aria-hidden="true">{image && !failed ? <img key={image} src={image} alt="" onError={() => setFailed(true)}/> : name.slice(0, 1)}</span>;
}
