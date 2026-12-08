const HOUR = 3_600_000;
const MINUTE = 60_000;
export const OVERNIGHT_BAR_MS = 5 * MINUTE;

const eastern = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", weekday: "short", hourCycle: "h23",
  hour: "2-digit", minute: "2-digit", second: "2-digit",
});

/** The US overnight trading session containing the given time. */
export function overnightSession(at: number, closeLagMinutes = 0) {
  const parts = Object.fromEntries(eastern.formatToParts(at).map((part) => [part.type, part.value]));
  const elapsed = Number(parts.hour) * HOUR + Number(parts.minute) * MINUTE + Number(parts.second) * 1000;
  const dayStart = Math.floor(at / 1000) * 1000 - elapsed;
  const evening = elapsed >= 20 * HOUR && !["Fri", "Sat"].includes(parts.weekday);
  const morning = elapsed < 4 * HOUR + closeLagMinutes * MINUTE && !["Sat", "Sun"].includes(parts.weekday);
  if (!evening && !morning) return null;
  const start = dayStart + (evening ? 20 : -4) * HOUR;
  return { start, end: start + 8 * HOUR };
}

export function delayedOvernightThrough(now: number, end: number) {
  return Math.min(end, Math.floor((now - 16 * MINUTE) / OVERNIGHT_BAR_MS) * OVERNIGHT_BAR_MS);
}

export function baselineBefore(bars: { at: number; price: number }[], at: number) {
  return bars.findLast((bar) => bar.at <= at)?.price;
}

/** Pick a Yahoo price and timestamp from the same session. */
export function latestYahooPrice(q: {
  regularMarketPrice?: number; regularMarketTime?: Date;
  preMarketPrice?: number; preMarketTime?: Date;
  postMarketPrice?: number; postMarketTime?: Date;
}) {
  const candidates = [
    { price: q.regularMarketPrice, at: q.regularMarketTime?.getTime() },
    { price: q.preMarketPrice, at: q.preMarketTime?.getTime() },
    { price: q.postMarketPrice, at: q.postMarketTime?.getTime() },
  ];
  return candidates
    .filter((quote): quote is { price: number; at: number } =>
      quote.price !== undefined && quote.price > 0 && Number.isFinite(quote.price)
      && quote.at !== undefined && Number.isFinite(quote.at))
    .sort((a, b) => b.at - a.at)[0];
}
