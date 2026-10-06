"use client";

import { useEffect, useRef, type ButtonHTMLAttributes } from "react";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { percentage: number; ringColor: string };

export default function ProgressPortrait({ percentage, ringColor, children, className = "", ...props }: Props) {
  const button = useRef<HTMLButtonElement>(null);
  const previous = useRef(percentage);
  const progress = Math.max(0, Math.min(100, percentage));

  useEffect(() => {
    const completed = previous.current < 100 && percentage >= 100;
    previous.current = percentage;
    if (!completed || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const badge = button.current?.querySelector(".profile-complete-mark");
    const animation = badge?.animate([
      { transform: "scale(.7)", opacity: 0 },
      { transform: "scale(1.12)", opacity: 1, offset: .65 },
      { transform: "scale(1)", opacity: 1 },
    ], { duration: 360, delay: 180, easing: "cubic-bezier(.22,1,.36,1)", fill: "backwards" });
    return () => animation?.cancel();
  }, [percentage]);

  return <button {...props} ref={button} type="button" className={`mate-portrait-slot animated-portrait ${className}`}>
    <svg className="portrait-progress-ring" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <circle cx="50" cy="50" r="47" fill="none" stroke="#e4eaed" strokeWidth="6"/>
      <circle className="portrait-progress-fill" cx="50" cy="50" r="47" fill="none" stroke={ringColor} strokeWidth="6" pathLength="100" strokeDasharray="100 100" strokeDashoffset={100 - progress}/>
    </svg>
    {children}
    {progress >= 100 && <span className="profile-complete-mark" aria-hidden="true">✓</span>}
  </button>;
}
