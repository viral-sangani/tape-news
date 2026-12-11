"use node";

import { v, type Infer } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { env } from "./lib/nodeEnv";
import { newsInput } from "./schema";
import { HOUR } from "./lib/events";
import { secNews } from "./lib/sec";
import { htmlToText } from "./lib/text";
import { yf } from "./lib/yahoo";

type Item = Infer<typeof newsInput>;

async function alpacaNews(symbols: string[], since: number): Promise<Item[]> {
  const id = env.ALPACA_KEY_ID;
  const secret = env.ALPACA_SECRET_KEY;
  if (!id || !secret) return [];
  const universe = new Map(symbols.map((symbol) => [symbol.replace(/-/g, "."), symbol]));
  const params = new URLSearchParams({
    symbols: [...universe.keys()].join(","), limit: "50", sort: "desc", include_content: "true",
  });
  const response = await fetch(`https://data.alpaca.markets/v1beta1/news?${params}`, {
    headers: { "APCA-API-KEY-ID": id, "APCA-API-SECRET-KEY": secret },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Alpaca HTTP ${response.status}`);
  const { news } = (await response.json()) as {
    news?: { id: number; headline: string; source?: string; author?: string; created_at: string;
      url?: string; content?: string; summary?: string; symbols: string[]; }[];
  };
  const receivedAt = Date.now();
  return (news ?? []).flatMap((n) => {
    const publishedAt = Date.parse(n.created_at);
    if (!(publishedAt >= since)) return [];
    const body = htmlToText(n.content || n.summary || "").slice(0, 6000);
    return n.symbols.flatMap((ticker) => {
      const symbol = universe.get(ticker);
      return symbol ? [{
        newsId: `alpaca:${n.id}:${symbol}`, symbol, headline: n.headline, publisher: n.source || n.author,
        link: n.url, publishedAt, receivedAt, source: "alpaca", body: body || undefined,
      }] : [];
    });
  });
}

async function yahooNews(symbol: string, query: string, since: number): Promise<Item[]> {
  const { news } = await yf.search(query, { newsCount: 8, quotesCount: 0 });
  const receivedAt = Date.now();
  return (news ?? [])
    .filter((n) => n.relatedTickers?.includes(symbol))
    .map((n) => ({
      newsId: `yahoo:${n.uuid}:${symbol}`, symbol, headline: n.title, publisher: n.publisher, link: n.link,
      publishedAt: new Date(n.providerPublishTime).getTime(), receivedAt, source: "yahoo",
      imageUrl: n.thumbnail?.resolutions?.slice().sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]?.url,
    }))
    .filter((n) => n.publishedAt >= since);
}

const edgarResult = v.object({
  status: v.union(v.literal("skipped"), v.literal("checked"), v.literal("error")),
  filings: v.number(),
});

export const poll = internalAction({
  args: { limit: v.number() },
  returns: v.object({ stocks: v.number(), queued: v.number(), edgar: edgarResult }),
  handler: async (ctx, { limit }): Promise<{ stocks: number; queued: number; edgar: Infer<typeof edgarResult> }> => {
    const stocks: { symbol: string; name: string; change1d?: number }[] = await ctx.runMutation(internal.newsData.rotate, { limit });
    const edgar: Infer<typeof edgarResult> = { status: "skipped", filings: 0 };
    if (!stocks.length) return { stocks: 0, queued: 0, edgar };
    const now = Date.now();
    const since = now - 36 * HOUR;
    const [alpaca, yahoo] = await Promise.all([
      alpacaNews(stocks.map((s) => s.symbol), since).catch((error) => {
        console.warn("Alpaca news:", error instanceof Error ? error.message.slice(0, 100) : "request failed");
        return [];
      }),
      Promise.all(stocks.map((s) => yahooNews(s.symbol, s.symbol, since).catch(() => []))),
    ]);

    const mover = await Promise.all(stocks.map(async ({ symbol, change1d }) => {
      if (Math.abs(change1d ?? 0) < 4) return [];
      const hasStory = await ctx.runQuery(internal.newsData.hasRecentEvent, { symbol, since: now - 24 * HOUR });
      if (hasStory) return [];
      const items = await yahooNews(symbol, `${symbol} stock ${(change1d ?? 0) >= 0 ? "rises" : "falls"} why`, now - 24 * HOUR).catch(() => []);
      return items.map((item) => ({ ...item, newsId: `mover:${item.newsId}`, mover: true }));
    }));
    const items = [...alpaca, ...yahoo.flat(), ...mover.flat()];
    let queued = await ctx.runMutation(internal.newsData.enqueue, { items });
    const email = await ctx.runQuery(internal.newsData.edgarContact, {});
    if (email) {
      const filings = await secNews(stocks, email, now).catch((error) => {
        console.warn("EDGAR news:", error instanceof Error ? error.message.slice(0, 100) : "request failed");
        return null;
      });
      edgar.status = filings === null ? "error" : "checked";
      edgar.filings = filings?.length ?? 0;
      if (filings?.length) queued += await ctx.runMutation(internal.newsData.enqueue, { items: filings });
    }
    return { stocks: stocks.length, queued, edgar };
  },
});
