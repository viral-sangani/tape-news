"use node";

import { env } from "../_generated/server";
import { OVERNIGHT_BAR_MS } from "./marketSessions";

type Price = { at: number; price: number };
type AlpacaBar = { t: string; c: number };

export async function overnightBars(symbols: string[], start: number, through: number) {
  const id = env.ALPACA_KEY_ID;
  const secret = env.ALPACA_SECRET_KEY;
  if (!id || !secret || through <= start) return null;

  const names = new Map(symbols.map((symbol) => [symbol.replace(/-/g, "."), symbol]));
  const params = new URLSearchParams({
    symbols: [...names.keys()].join(","),
    feed: "boats",
    timeframe: "5Min",
    start: new Date(start).toISOString(),
    end: new Date(through).toISOString(),
    limit: "10000",
  });
  const res = await fetch(`https://data.alpaca.markets/v2/stocks/bars?${params}`, {
    headers: { "APCA-API-KEY-ID": id, "APCA-API-SECRET-KEY": secret },
    signal: AbortSignal.timeout(6500),
  });
  if (!res.ok) throw new Error(`Alpaca overnight bars ${res.status}`);
  const result = (await res.json()) as { bars?: Record<string, AlpacaBar[]>; next_page_token?: string | null };
  // A batch of at most 50 tickers over eight hours fits in one 5-minute page.
  if (result.next_page_token) throw new Error("Overnight response was truncated");
  const bySymbol: Record<string, Price[]> = {};
  for (const [ticker, rows] of Object.entries(result.bars ?? {})) {
    const symbol = names.get(ticker);
    if (!symbol) continue;
    bySymbol[symbol] = rows
      .map((bar) => ({ at: Date.parse(bar.t) + OVERNIGHT_BAR_MS, price: bar.c }))
      .filter((bar) => bar.at > start && bar.at <= through && Number.isFinite(bar.price) && bar.price > 0)
      .sort((a, b) => a.at - b.at);
  }
  return { start, through, bySymbol };
}
