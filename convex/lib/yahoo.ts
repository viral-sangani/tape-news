"use node";

import YahooFinance from "yahoo-finance2";
import { overnightBars } from "./alpacaOvernight";
import { baselineBefore, delayedOvernightThrough, OVERNIGHT_BAR_MS, overnightSession } from "./marketSessions";
import { unadjustForSplits, type Split } from "./splits";

export const yf = new YahooFinance({ suppressNotices: ["yahooSurvey"] });

/** Price before the story, as traded then. `splits` are the asset's listed splits. */
export async function priceAtPublication(symbol: string, timestamp: number, splits?: readonly Split[]) {
  const session = overnightSession(timestamp);
  if (session && delayedOvernightThrough(Date.now(), session.end) >= Math.floor(timestamp / OVERNIGHT_BAR_MS) * OVERNIGHT_BAR_MS) {
    const through = Math.floor(timestamp / OVERNIGHT_BAR_MS) * OVERNIGHT_BAR_MS;
    const overnight = await overnightBars([symbol], session.start, through).catch(() => null);
    const price = baselineBefore(overnight?.bySymbol[symbol] ?? [], timestamp);
    if (price !== undefined) return price;
  }
  const { quotes } = await yf.chart(symbol, {
    period1: new Date(timestamp - 7 * 864e5),
    period2: new Date(timestamp),
    interval: "5m",
    includePrePost: true,
  });
  const bar = quotes.findLast((q) => q.date.getTime() + 5 * 60_000 <= timestamp && q.close != null && q.close > 0);
  // Yahoo's bars are adjusted for splits it has listed, even ones after this story.
  return bar?.close ? unadjustForSplits(bar.close, bar.date.getTime(), splits) : undefined;
}

export async function reportedEarnings(symbol: string, publishedAt: number) {
  const { earnings, earningsTrend, calendarEvents } = await yf.quoteSummary(symbol, { modules: ["earnings", "earningsTrend", "calendarEvents"] });
  const quarter = earnings?.earningsChart.quarterly.find((q) => q.reportedDate
    && Math.abs(q.reportedDate.getTime() - publishedAt) <= 2 * 864e5 && q.actual != null);
  if (!quarter) return null;
  const revenue = earnings?.financialsChart.quarterly.find((q) => q.fiscalQuarter === quarter.fiscalQuarter);
  const estimate = earningsTrend?.trend.find((q) => q.endDate?.getTime() === quarter.periodEndDate.getTime());
  const calendar = calendarEvents?.earnings;
  const calendarMatches = calendar?.earningsDate.some((d) => Math.abs(d.getTime() - publishedAt) <= 2 * 864e5);
  return {
    fiscalQuarter: quarter.fiscalQuarter,
    epsActual: quarter.actual,
    epsEstimate: quarter.estimate,
    epsMethodology: earnings?.defaultMethodology,
    revenueActual: revenue?.revenue,
    revenueEstimate: estimate?.revenueEstimate.avg ?? (calendarMatches ? calendar?.revenueAverage : undefined),
    currency: earnings?.financialCurrency,
  };
}
