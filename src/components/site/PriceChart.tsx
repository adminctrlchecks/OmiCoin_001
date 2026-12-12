import { usd } from "@/lib/omi";

export function PriceChart({ rows, label = "Price history", format = usd }: { rows: { price_cents: number }[]; label?: string; format?: (n: number) => string }) {
  const pts = [...rows].reverse();
  if (pts.length < 2) return <p className="text-sm text-muted-foreground">The price chart appears after the first price change.</p>;
  const vals = pts.map((p) => p.price_cents);
  const lo = Math.min(...vals), hi = Math.max(...vals), span = Math.max(hi - lo, 1);
  const d = pts.map((p, i) => `${(i / (pts.length - 1)) * 300},${50 - ((p.price_cents - lo) / span) * 44 - 3}`).join(" ");
  return (
    <svg viewBox="0 0 300 50" className="h-16 w-full max-w-md" role="img" aria-label={`${label} from ${format(vals[0]!)} to ${format(vals[vals.length - 1]!)}`}>
      <polyline points={d} fill="none" stroke="currentColor" strokeWidth="2" className="text-primary" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
