// Percent change helpers shared by mutations. Closes are daily, oldest first;
// the last entry is the most recent session (today's bar while the market is open).

export function pct(now: number | undefined, then: number | undefined): number | undefined {
  if (now === undefined || then === undefined || then === 0) return undefined;
  return (now / then - 1) * 100;
}

function sessionsAgo(closes: number[], n: number): number | undefined {
  const i = closes.length - 1 - n;
  if (i < 0) return closes.length ? closes[0] : undefined;
  return closes[i];
}

export function multiDayReturns(price: number | undefined, closes: number[]) {
  const last = price ?? closes.at(-1);
  return {
    change3d: pct(last, sessionsAgo(closes, 3)),
    change7d: pct(last, sessionsAgo(closes, 5)), // 7 calendar days ≈ 5 sessions
    change1m: pct(last, sessionsAgo(closes, 21)),
  };
}
