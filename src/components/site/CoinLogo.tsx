import { useId } from "react";

// Omicoin mark: gradient coin, inner ring, open-ring Ω with two feet and a centre dot.
export function CoinLogo({ className }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 120 120" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#9d86ff" /><stop offset="1" stopColor="#00c2a8" /></linearGradient>
        <linearGradient id={`r${id}`} x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="#fff" stopOpacity=".25" /><stop offset="1" stopColor="#fff" stopOpacity=".9" /></linearGradient>
      </defs>
      <circle cx="60" cy="60" r="56" fill={`url(#g${id})`} />
      <circle cx="60" cy="60" r="45" fill="none" stroke={`url(#r${id})`} strokeWidth="3" />
      <path d="M38 82h14c-9-5-14-13-14-22 0-12 9-21 22-21s22 9 22 21c0 9-5 17-14 22h14" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="60" cy="60" r="5" fill="#fff" />
    </svg>
  );
}
