import { BookOpen, Droplets, Dumbbell, Footprints, GraduationCap, Music2, Target } from "lucide-react";

export const goalIconChoices = [
  { value: "auto", label: "자동", icon: Target },
  { value: "book", label: "독서", icon: BookOpen },
  { value: "run", label: "러닝", icon: Footprints },
  { value: "study", label: "공부", icon: GraduationCap },
  { value: "fitness", label: "운동", icon: Dumbbell },
  { value: "music", label: "음악", icon: Music2 },
  { value: "water", label: "물 마시기", icon: Droplets },
  { value: "habit", label: "기타", icon: Target },
] as const;

export function inferredIcon(title: string) {
  if (/독서|책|read|book/i.test(title)) return "book";
  if (/러닝|달리|걷|산책|run|walk/i.test(title)) return "run";
  if (/공부|학습|문제|영어|study/i.test(title)) return "study";
  if (/운동|헬스|스트레칭|fitness/i.test(title)) return "fitness";
  if (/음악|악기|music/i.test(title)) return "music";
  if (/물|수분|water/i.test(title)) return "water";
  return "habit";
}

export default function GoalIcon({ title, icon, className = "" }: { title: string; icon?: string | null; className?: string }) {
  const choice = !icon || icon === "auto" ? inferredIcon(title) : icon;
  const Icon = goalIconChoices.find(item => item.value === choice)?.icon ?? Target;
  return <span className={`goal-visual ${className}`} aria-hidden="true">{choice.startsWith("data:image/") ? <img src={choice} alt=""/> : <Icon size={24} strokeWidth={1.9}/>}</span>;
}
