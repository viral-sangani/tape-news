import { pathFrom, seriesPoints } from "@/lib/format";

/** Tiny 7-day line for the dips list. */
export function Sparkline({ values }: { values: number[] }) {
  const pts = seriesPoints(values, 64, 24, 2);
  if (!pts.length) return <span className="h-6 w-16" />;
  return (
    <svg aria-hidden width="64" height="24" viewBox="0 0 64 24" className="shrink-0 text-spark">
      <path d={pathFrom(pts)} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
