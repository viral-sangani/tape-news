import { v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import { articleReceipt, articleUrl, displayedStoryMove, legacyCoverage, publicOrder, referenceOnPriceBasis, sameSource } from "./lib/events";
import { notificationPriority, sentimentFromBullets } from "./lib/newsClassification";
import type { Doc } from "./_generated/dataModel";

const quote = (a: Doc<"assets"> | null | undefined) =>
  a
    ? {
        name: a.name,
        logo: a.logo ?? null,
        price: a.price ?? null,
        change: a.change ?? null,
        change1d: a.change1d ?? null,
        closes: a.closes,
      }
    : null;

async function assetBySymbol(ctx: QueryCtx, symbol: string) {
  return await ctx.db
    .query("assets")
    .withIndex("by_symbol", (q) => q.eq("symbol", symbol))
    .unique();
}

async function resolveStory(ctx: QueryCtx, id: string | undefined) {
  const normalized = id ? ctx.db.normalizeId("stories", id) : null;
  let story = normalized ? await ctx.db.get("stories", normalized) : null;
  for (let hop = 0; story?.mergedInto && hop < 5; hop++) {
    story = await ctx.db.get("stories", story.mergedInto);
  }
  return story && !story.mergedInto && !story.discarded ? story : null;
}

function toStory(s: Doc<"stories">, asset: Doc<"assets"> | null) {
  const coverage = s.coverage ?? legacyCoverage(s);
  return {
    id: s._id,
    symbol: s.symbol,
    title: s.title,
    summary: s.summary,
    publishedAt: s.publishedAt,
    imageUrl: s.imageUrl ?? null,
    link: s.link ?? null,
    sourceCount: coverage.length,
    sentiment: s.sentiment ?? sentimentFromBullets(s.bullets),
    priority: notificationPriority(s),
    topic: s.topic ?? "other" as const,
    unconfirmed: coverage.every((source) => source.level === "Unconfirmed"),
    ...displayedStoryMove(s, asset),
    overnightQuote: asset?.overnightQuoteStart !== undefined,
    quote: quote(asset),
  };
}

/** Return recent cards by first public time, or resolve a device's saved story IDs. */
export const feed = query({
  args: { symbol: v.optional(v.string()), focus: v.optional(v.string()), saved: v.optional(v.array(v.string())) },
  handler: async (ctx, { symbol, focus, saved }) => {
    const savedIds = saved ? [...new Set(saved.slice(0, 100))] : undefined;
    const [stories, selected] = await Promise.all([
      savedIds
        ? Promise.all(savedIds.map((id) => resolveStory(ctx, id)))
        : symbol
          ? ctx.db.query("stories").withIndex("by_symbol_and_mergedInto_and_publishedAt", (q) => q.eq("symbol", symbol).eq("mergedInto", undefined)).order("desc").take(60)
          : ctx.db.query("stories").withIndex("by_feedVisible_and_publishedAt", (q) => q.eq("feedVisible", true)).order("desc").take(60),
      resolveStory(ctx, focus),
    ]);
    const recent = stories.filter((s): s is Doc<"stories"> => s !== null && !s.discarded && !s.mergedInto)
      .slice(0, saved !== undefined ? 100 : symbol ? 30 : 60);
    if (selected && (!symbol || selected.symbol === symbol) && !recent.some((s) => s._id === selected._id)) recent.push(selected);
    const cache = new Map<string, Promise<Doc<"assets"> | null>>();
    const matches = new Map<string, string[]>();
    if (savedIds) {
      stories.forEach((story, index) => {
        if (story) matches.set(story._id, [...(matches.get(story._id) ?? []), savedIds[index]]);
      });
    }
    const unique = [...new Map(recent.map((story) => [story._id, story])).values()];
    const cards = await Promise.all(unique.map(async (story) => {
      if (!cache.has(story.symbol)) cache.set(story.symbol, assetBySymbol(ctx, story.symbol));
      const asset = (await cache.get(story.symbol)) ?? null;
      return asset?.isEtf ? null : { ...toStory(story, asset), focused: story._id === selected?._id, savedIds: matches.get(story._id) ?? [] };
    }));
    return cards.filter((story) => story !== null);
  },
});

/** One row per company that has Solana tokens; every token variant is nested under it. */
export const dips = query({
  args: {},
  handler: async (ctx) => {
    const tokens = await ctx.db
      .query("tokens")
      .withIndex("by_active", (q) => q.eq("active", true))
      .take(1000);
    const groups = new Map<string, typeof tokens>();
    for (const t of tokens) groups.set(t.underlying, [...(groups.get(t.underlying) ?? []), t]);

    const rows = [];
    for (const [symbol, variants] of groups) {
      const a = await assetBySymbol(ctx, symbol);
      if (!a) continue;
      rows.push({
        symbol: a.symbol,
        name: a.name,
        logo: a.logo ?? null,
        stockPrice: a.price ?? null,
        change: {
          "24H": a.change1d ?? null,
          "3D": a.change3d ?? null,
          "7D": a.change7d ?? null,
          "1M": a.change1m ?? null,
        },
        spark: a.closes.slice(-6),
        variants: variants
          .sort((x, y) => (y.liquidity ?? 0) - (x.liquidity ?? 0))
          .map((t) => ({
            mint: t.mint,
            token: t.symbol,
            issuer: t.issuer,
            price: t.price ?? null,
            change24h: t.change24h ?? null,
          })),
      });
    }
    return rows;
  },
});

/** Everything the stock detail screen needs. */
export const detail = query({
  args: { symbol: v.string(), storyId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const a = await assetBySymbol(ctx, args.symbol);
    if (!a) return null;
    const tokens = await ctx.db
      .query("tokens")
      .withIndex("by_underlying", (q) => q.eq("underlying", args.symbol))
      .take(10);
    const stats = await ctx.db
      .query("keyStats")
      .withIndex("by_symbol", (q) => q.eq("symbol", args.symbol))
      .unique();
    const recent = await ctx.db
      .query("stories")
      .withIndex("by_symbol_and_mergedInto", (q) => q.eq("symbol", args.symbol).eq("mergedInto", undefined))
      .order("desc").take(12);
    const stories = recent.filter((s) => !s.discarded);
    const requested = await resolveStory(ctx, args.storyId);
    const story = requested?.symbol === args.symbol ? requested : stories[0];
    const coverage = story ? story.coverage ?? legacyCoverage(story) : [];
    const original = story && coverage.some((source) => !source.receipts?.length)
      ? await ctx.db.query("newsItems").withIndex("by_newsId", (q) => q.eq("newsId", story.newsId)).unique()
      : null;
    const timedCoverage = coverage.map((source) => {
      if (!original || source.receipts?.length || !sameSource(source, {
        link: articleUrl(original.link), site: original.publisher ?? "Publisher", headline: original.headline,
      })) return source;
      const filing = original.source === "sec-8k" || original.source === "sec-form4";
      return {
        ...source,
        publishedAt: filing ? undefined : original.publishedAt,
        acceptedAt: filing ? original.publishedAt : undefined,
        receipts: [articleReceipt(original)],
      };
    });
    return {
      symbol: a.symbol,
      name: a.name,
      logo: a.logo ?? null,
      exchange: a.exchange ?? null,
      price: a.price ?? null,
      change: a.change ?? null,
      marketState: a.marketState ?? null,
      changes: {
        "24H": a.change1d ?? null,
        "3D": a.change3d ?? null,
        "7D": a.change7d ?? null,
        "1M": a.change1m ?? null,
      },
      closes: a.closes,
      why: story?.bullets ?? [],
      storyTiming: story ? {
        firstPublicAt: story.publishedAt,
        firstPublicKind: story.publicTimeKind ?? null,
        referencePrice: referenceOnPriceBasis(story, a) ?? null,
        ...displayedStoryMove(story, a),
        priceAsOf: a.priceAsOf ?? null,
        overnightQuote: a.overnightQuoteStart !== undefined,
      } : null,
      stats: stats
        ? {
            marketCap: stats.marketCap ?? null,
            pe: stats.pe ?? null,
            volume: stats.volume ?? null,
            avgVolume: stats.avgVolume ?? null,
            low52: stats.low52 ?? null,
            high52: stats.high52 ?? null,
            earningsDate: stats.earningsDate ?? null,
          }
        : null,
      tokens: tokens
        .filter((t) => t.active)
        .sort((x, y) => (y.liquidity ?? 0) - (x.liquidity ?? 0))
        .map((t) => ({
          mint: t.mint,
          token: t.symbol,
          issuer: t.issuer,
          price: t.price ?? null,
          change24h: t.change24h ?? null,
        })),
      more: stories.filter((s) => s._id !== story?._id).slice(0, 3)
        .map((s) => ({ id: s._id, title: s.title, publishedAt: s.publishedAt })),
      // Kept for clients still running the previous PWA bundle during rollout.
      sources: stories.slice(0, 4).flatMap((s) => legacyCoverage(s).flatMap((source) =>
        source.link ? [{ id: s._id, site: source.site, headline: source.headline, link: source.link }] : [])),
      coverage: timedCoverage.sort((x, y) => publicOrder(x) - publicOrder(y))
        .map(({ site, headline, level, link, publishedAt, acceptedAt, receipts }) => ({
          site, headline, level, link: link ?? null,
          publishedAt: publishedAt ?? null, acceptedAt: acceptedAt ?? null, receipts: receipts ?? [],
        })),
    };
  },
});
