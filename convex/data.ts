import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { issuer, stockSplit } from "./schema";
import { multiDayReturns } from "./lib/returns";
import { priceOnCloseBasis } from "./lib/splits";
import { baselineBefore } from "./lib/marketSessions";

const MAX_ASSETS = 1000;
const MAX_TOKENS = 2000;

// ---------- reads used by actions ----------

export const activeSymbols = internalQuery({
  args: {},
  returns: v.array(v.string()),
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("assets")
      .withIndex("by_active_and_newsCheckedAt", (q) => q.eq("active", true))
      .take(MAX_ASSETS);
    return rows.map((a) => a.symbol);
  },
});

export const activeMints = internalQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("tokens")
      .withIndex("by_active", (q) => q.eq("active", true))
      .take(MAX_TOKENS);
    return rows.map((t) => t.mint);
  },
});

export const stalestCloses = internalQuery({
  args: { limit: v.number() },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("assets")
      .withIndex("by_active_and_closesUpdatedAt", (q) => q.eq("active", true))
      .order("asc")
      .take(args.limit);
    return rows.map((a) => a.symbol);
  },
});

export const keyStatsAge = internalQuery({
  args: { symbol: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("keyStats")
      .withIndex("by_symbol", (q) => q.eq("symbol", args.symbol))
      .unique();
    return row ? row.fetchedAt : null;
  },
});

// ---------- writes ----------

export const upsertUniverse = internalMutation({
  args: {
    assets: v.array(v.object({ symbol: v.string(), name: v.string(), exchange: v.optional(v.string()), isEtf: v.boolean() })),
    tokens: v.array(
      v.object({
        mint: v.string(),
        symbol: v.string(),
        issuer,
        underlying: v.string(),
        name: v.string(),
        icon: v.optional(v.string()),
        price: v.optional(v.number()),
        change24h: v.optional(v.number()),
        liquidity: v.optional(v.number()),
        holders: v.optional(v.number()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const keepAssets = new Set(args.assets.map((a) => a.symbol));
    for (const a of args.assets) {
      const existing = await ctx.db
        .query("assets")
        .withIndex("by_symbol", (q) => q.eq("symbol", a.symbol))
        .unique();
      if (existing) {
        await ctx.db.patch("assets", existing._id, { ...a, active: true });
      } else {
        await ctx.db.insert("assets", {
          symbol: a.symbol,
          name: a.name,
          exchange: a.exchange,
          closes: [],
          closesUpdatedAt: 0,
          newsCheckedAt: 0,
          active: true,
        });
      }
    }
    for await (const a of ctx.db.query("assets")) {
      if (a.active && !keepAssets.has(a.symbol)) await ctx.db.patch("assets", a._id, { active: false });
    }

    const keepTokens = new Set(args.tokens.map((t) => t.mint));
    for (const t of args.tokens) {
      const existing = await ctx.db
        .query("tokens")
        .withIndex("by_mint", (q) => q.eq("mint", t.mint))
        .unique();
      const fields = { ...t, priceUpdatedAt: now, active: keepAssets.has(t.underlying) };
      if (existing) await ctx.db.patch("tokens", existing._id, fields);
      else await ctx.db.insert("tokens", fields);
    }
    for await (const t of ctx.db.query("tokens")) {
      if (t.active && !keepTokens.has(t.mint)) await ctx.db.patch("tokens", t._id, { active: false });
    }
    return null;
  },
});

export const applyTokenPrices = internalMutation({
  args: {
    prices: v.array(
      v.object({
        mint: v.string(),
        price: v.number(),
        change24h: v.optional(v.number()),
        liquidity: v.optional(v.number()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    for (const p of args.prices) {
      const t = await ctx.db
        .query("tokens")
        .withIndex("by_mint", (q) => q.eq("mint", p.mint))
        .unique();
      if (!t) continue;
      await ctx.db.patch("tokens", t._id, {
        price: p.price,
        change24h: p.change24h ?? t.change24h,
        liquidity: p.liquidity ?? t.liquidity,
        priceUpdatedAt: now,
      });
    }
    return null;
  },
});

export const applyQuotes = internalMutation({
  args: {
    overnight: v.optional(v.object({
      start: v.number(),
      through: v.number(),
      bySymbol: v.record(v.string(), v.array(v.object({ at: v.number(), price: v.number() }))),
    })),
    quotes: v.array(
      v.object({
        symbol: v.string(),
        price: v.number(),
        change: v.optional(v.number()),
        priceAsOf: v.optional(v.number()),
        overnightQuoteStart: v.optional(v.number()),
        change1d: v.optional(v.number()),
        marketState: v.optional(v.string()),
        isEtf: v.boolean(),
      }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const now = Date.now();
    for (const q of args.quotes) {
      const a = await ctx.db
        .query("assets")
        .withIndex("by_symbol", (ix) => ix.eq("symbol", q.symbol))
        .unique();
      if (!a) continue;
      const keepExisting = a.price !== undefined && (a.priceAsOf ?? 0) > (q.priceAsOf ?? 0);
      const price = keepExisting ? a.price! : q.price;
      const priceAsOf = keepExisting ? a.priceAsOf : q.priceAsOf;
      await ctx.db.patch("assets", a._id, {
        ...q,
        price,
        priceAsOf,
        overnightQuoteStart: keepExisting ? a.overnightQuoteStart : q.overnightQuoteStart,
        ...multiDayReturns(priceOnCloseBasis({ ...a, price, priceAsOf }, now), a.closes),
        quoteUpdatedAt: now,
      });
      const overnight = args.overnight;
      const bars = overnight?.bySymbol[q.symbol];
      if (!overnight || !bars?.length) continue;
      const stories = await ctx.db.query("stories")
        .withIndex("by_symbol_and_mergedInto_and_publishedAt", (ix) => ix.eq("symbol", q.symbol)
          .eq("mergedInto", undefined).gte("publishedAt", overnight.start).lte("publishedAt", overnight.through))
        .take(60);
      for (const story of stories) {
        if (story.overnightReferenceCheckedFor === overnight.start || story.discarded) continue;
        const priceBefore = baselineBefore(bars, story.publishedAt);
        await ctx.db.patch("stories", story._id, {
          referencePrice: priceBefore ?? story.referencePrice,
          overnightReferenceCheckedFor: overnight.start,
        });
      }
    }
    return null;
  },
});

export const applyCloses = internalMutation({
  args: {
    symbol: v.string(),
    closes: v.array(v.number()),
    // Yahoo's splits since `splitsSince`. Omitted when the closes came from another source.
    splits: v.optional(v.array(stockSplit)),
    splitsSince: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const a = await ctx.db
      .query("assets")
      .withIndex("by_symbol", (q) => q.eq("symbol", args.symbol))
      .unique();
    if (!a) return null;
    const now = Date.now();
    const closes = args.closes.slice(-23);
    // Older splits stay for story moves; Yahoo's list replaces the rest.
    const kept = args.splits === undefined ? a.splits
      : [...(a.splits ?? []).filter((split) => split.at < (args.splitsSince ?? 0)), ...args.splits].slice(-10);
    const splits = kept?.length ? kept : undefined;
    await ctx.db.patch("assets", a._id, {
      closes,
      splits,
      ...multiDayReturns(priceOnCloseBasis({ ...a, closes, splits }, now), closes),
      closesUpdatedAt: now,
    });
    return null;
  },
});

export const recentStoriesForMeta = internalQuery({
  args: { limit: v.number() },
  handler: async (ctx, args) => {
    const rows = await ctx.db.query("stories").withIndex("by_publishedAt").order("desc").take(args.limit);
    return rows
      .filter((s) => s.link)
      .map((s) => ({ newsId: s.newsId, link: s.link!, hasImage: !!s.imageUrl, publishedAt: s.publishedAt }));
  },
});

export const patchStoryMeta = internalMutation({
  args: { newsId: v.string(), imageUrl: v.optional(v.string()), publishedAt: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const s = await ctx.db
      .query("stories")
      .withIndex("by_newsId", (q) => q.eq("newsId", args.newsId))
      .unique();
    if (!s) return null;
    await ctx.db.patch("stories", s._id, {
      ...(args.imageUrl ? { imageUrl: args.imageUrl } : {}),
      ...(args.publishedAt && !s.publicTimeKind && args.publishedAt !== s.publishedAt
        ? { publishedAt: args.publishedAt, referencePrice: undefined, overnightReferenceCheckedFor: undefined, publicTimeKind: undefined }
        : {}),
    });
    return null;
  },
});

export const setLogos = internalMutation({
  args: { logos: v.array(v.object({ symbol: v.string(), logo: v.string(), name: v.optional(v.string()) })) },
  handler: async (ctx, args) => {
    for (const l of args.logos) {
      const a = await ctx.db
        .query("assets")
        .withIndex("by_symbol", (q) => q.eq("symbol", l.symbol))
        .unique();
      if (a) await ctx.db.patch("assets", a._id, { logo: l.logo, ...(l.name ? { name: l.name } : {}) });
    }
    return null;
  },
});

export const saveKeyStats = internalMutation({
  args: {
    symbol: v.string(),
    marketCap: v.optional(v.number()),
    pe: v.optional(v.number()),
    volume: v.optional(v.number()),
    avgVolume: v.optional(v.number()),
    low52: v.optional(v.number()),
    high52: v.optional(v.number()),
    earningsDate: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("keyStats")
      .withIndex("by_symbol", (q) => q.eq("symbol", args.symbol))
      .unique();
    const doc = { ...args, fetchedAt: Date.now() };
    if (row) await ctx.db.replace("keyStats", row._id, doc);
    else await ctx.db.insert("keyStats", doc);
    return null;
  },
});
