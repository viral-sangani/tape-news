const MINUS = "−";

export function fmtPrice(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  const digits = n >= 1 ? 2 : 4;
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

/** "+2.41%" / "−3.62%" */
export function fmtPct(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const sign = n > 0 ? "+" : n < 0 ? MINUS : "";
  return `${sign}${Math.abs(n).toFixed(2)}%`;
}

/** "▲ 2.41%" / "▼ 3.62%" */
export function fmtArrowPct(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return `${n >= 0 ? "▲" : "▼"} ${Math.abs(n).toFixed(2)}%`;
}

export function fmtCompact(n: number | null | undefined, prefix = ""): string {
  if (n === null || n === undefined) return "—";
  const abs = Math.abs(n);
  const units: [number, string][] = [
    [1e12, "T"],
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "K"],
  ];
  for (const [size, unit] of units) {
    if (abs >= size) return `${prefix}${(n / size).toFixed(abs / size >= 100 ? 0 : 2)}${unit}`;
  }
  return `${prefix}${n.toFixed(0)}`;
}

export function toneClass(n: number | null | undefined): string {
  if (n === null || n === undefined) return "text-muted-foreground";
  return n >= 0 ? "text-up" : "text-down";
}

export function fmtDate(ms: number | null | undefined): string {
  if (!ms) return "—";
  return new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function fmtDateTime(ms: number): string {
  return new Date(ms).toLocaleString("en-US", {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
  });
}

/** Map a series to SVG polyline points inside a w×h box (with vertical padding). */
export function seriesPoints(values: number[], w: number, h: number, pad = 4): { x: number; y: number }[] {
  if (values.length < 2) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  return values.map((v, i) => ({
    x: (i / (values.length - 1)) * w,
    y: pad + ((max - v) / span) * (h - pad * 2),
  }));
}

export function pathFrom(points: { x: number; y: number }[]): string {
  return points.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");
}

/** Recent timestamps read as relative time. Older ones use the local date. */
export function timeAgo(ms: number, now: number, includeClock = false): string {
  const elapsed = now - ms;
  const minutes = Math.floor(Math.abs(elapsed) / 60_000);
  if (minutes >= 24 * 60) return includeClock ? fmtDateTime(ms) : fmtDate(ms);
  if (minutes < 1) return elapsed >= 0 ? "Just now" : "In a moment";
  const hours = Math.floor(minutes / 60);
  const interval = hours === 0 ? `${minutes} min` : `${hours} ${hours === 1 ? "hour" : "hours"}`;
  return elapsed >= 0 ? `${interval} ago` : `In ${interval}`;
}

export function fmtStoryMove(move: number | null, status: string) {
  if (status === "market-closed") return "Market closed";
  if (move !== null) return fmtPct(move);
  return status === "awaiting-quote" ? "Awaiting quote" : "Unavailable";
}
