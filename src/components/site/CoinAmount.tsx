import { num } from "@/lib/omi";
import { CoinLogo } from "./CoinLogo";

// Coin amount for table cells: the coin mark stands in for the unit, like "$" in the money columns.
// Screen readers and the hover title still get "500 OMI".
export function CoinAmount({ value, className = "" }: { value: number; className?: string }) {
  const text = num(value);
  return (
    <span className={`inline-flex items-center gap-1 tabular-nums ${className}`} title={`${text} OMI`}>
      <CoinLogo className="size-4 shrink-0" />
      <span className="font-bold">{text}</span>
      <span className="sr-only"> OMI</span>
    </span>
  );
}
