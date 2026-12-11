import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const issuer = v.union(v.literal("xStocks"), v.literal("Backpack"));
export const tone = v.union(v.literal("up"), v.literal("down"), v.literal("neutral"));
export const sentiment = v.union(v.literal("bullish"), v.literal("bearish"), v.literal("mixed"), v.literal("neutral"));
export const alertSeverity = v.union(v.literal("medium"), v.literal("high"), v.literal("urgent"));
export const newsPriority = v.union(v.literal("low"), alertSeverity);
export const newsTopic = v.union(v.literal("earnings"), v.literal("guidance"), v.literal("merger"), v.literal("regulation"), v.literal("analyst"), v.literal("company"), v.literal("market"), v.literal("other"));
export const jevReview = v.object({
  model: v.string(),
  elapsedMs: v.number(),
  relevance: v.number(),
  sentiment,
  priority: newsPriority,
  duplicateOf: v.optional(v.id("stories")),
  wouldSkip: v.boolean(),
  writerRelevant: v.optional(v.boolean()),
  writerPriority: v.optional(newsPriority),
});

// See lib/splits.ts.
export const stockSplit = v.object({ at: v.number(), factor: v.number(), closeBefore: v.optional(v.number()) });

export const coverageLevel = v.union(v.literal("Filing"), v.literal("Report"), v.literal("Unconfirmed"));
export const publicTimeKind = v.union(v.literal("published"), v.literal("observed"));
export const coverageSource = v.object({
  site: v.string(),
  headline: v.string(),
  link: v.optional(v.string()),
  level: coverageLevel,
  text: v.optional(v.string()),
  publishedAt: v.optional(v.number()),
  acceptedAt: v.optional(v.number()),
  receipts: v.optional(v.array(v.object({ provider: v.string(), receivedAt: v.number() }))),
});

export const newsInput = v.object({
  newsId: v.string(),
  symbol: v.string(),
  headline: v.string(),
  publisher: v.optional(v.string()),
  link: v.optional(v.string()),
  publishedAt: v.number(),
  receivedAt: v.optional(v.number()),
  source: v.optional(v.string()),
  body: v.optional(v.string()),
  imageUrl: v.optional(v.string()),
  mover: v.optional(v.boolean()),
});

export default defineSchema({
  // One row per underlying US stock that has at least one Solana token.
  assets: defineTable({
    symbol: v.string(), // Yahoo symbol, e.g. "NVDA", "BRK-B"
    name: v.string(),
    exchange: v.optional(v.string()),
    logo: v.optional(v.string()),
    price: v.optional(v.number()),
    change: v.optional(v.number()), // absolute day change in USD
    change1d: v.optional(v.number()), // percent
    change3d: v.optional(v.number()),
    change7d: v.optional(v.number()),
    change1m: v.optional(v.number()),
    // Last ~23 daily closes, oldest first (bounded, used for charts). Split-adjusted by Yahoo.
    closes: v.array(v.number()),
    // Splits Yahoo has listed, oldest first, including one not yet in effect (at most 10).
    splits: v.optional(v.array(stockSplit)),
    marketState: v.optional(v.string()),
    quoteUpdatedAt: v.optional(v.number()),
    priceAsOf: v.optional(v.number()),
    overnightQuoteStart: v.optional(v.number()),
    closesUpdatedAt: v.number(),
    newsCheckedAt: v.number(),
    active: v.boolean(),
    isEtf: v.optional(v.boolean()),
    newsLeaseUntil: v.optional(v.number()),
  })
    .index("by_symbol", ["symbol"])
    .index("by_active_and_newsCheckedAt", ["active", "newsCheckedAt"])
    .index("by_active_and_isEtf_and_newsCheckedAt", ["active", "isEtf", "newsCheckedAt"])
    .index("by_active_and_closesUpdatedAt", ["active", "closesUpdatedAt"]),

  // Solana tokens (xStocks + Backpack) that track an asset.
  tokens: defineTable({
    mint: v.string(),
    symbol: v.string(), // token symbol, e.g. "NVDAx" or "NVDA"
    issuer,
    underlying: v.string(), // asset symbol
    name: v.string(),
    icon: v.optional(v.string()),
    price: v.optional(v.number()),
    change24h: v.optional(v.number()), // percent
    liquidity: v.optional(v.number()),
    holders: v.optional(v.number()),
    priceUpdatedAt: v.optional(v.number()),
    active: v.boolean(),
  })
    .index("by_mint", ["mint"])
    .index("by_underlying", ["underlying"])
    .index("by_active", ["active"]),

  // Every news item we have seen, so each is summarised at most once.
  newsItems: defineTable({
    ...newsInput.fields,
    jevReview: v.optional(jevReview),
    rescore: v.optional(v.boolean()),
    leaseAttempts: v.optional(v.number()),
    status: v.union(
      v.literal("pending"),
      v.literal("done"),
      v.literal("skipped"),
      v.literal("failed"),
    ),
  })
    .index("by_newsId", ["newsId"])
    .index("by_symbol_and_status_and_publishedAt", ["symbol", "status", "publishedAt"]),

  // AI-written story cards shown in the feed.
  stories: defineTable({
    newsId: v.string(),
    symbol: v.string(),
    title: v.string(),
    summary: v.string(),
    bullets: v.array(v.object({ text: v.string(), tone })),
    headline: v.string(),
    publisher: v.optional(v.string()),
    link: v.optional(v.string()),
    publishedAt: v.number(),
    imageUrl: v.optional(v.string()),
    model: v.string(),
    impact: v.optional(v.number()),
    sentiment: v.optional(sentiment),
    priority: v.optional(newsPriority),
    topic: v.optional(newsTopic),
    alertPriority: v.optional(newsPriority),
    coverage: v.optional(v.array(coverageSource)),
    referencePrice: v.optional(v.number()),
    overnightReferenceCheckedFor: v.optional(v.number()),
    publicTimeKind: v.optional(publicTimeKind),
    mergedInto: v.optional(v.id("stories")),
    feedVisible: v.optional(v.boolean()),
    urgentAt: v.optional(v.number()),
    discarded: v.optional(v.boolean()),
  })
    .index("by_newsId", ["newsId"])
    .index("by_publishedAt", ["publishedAt"])
    .index("by_feedVisible", ["feedVisible"])
    .index("by_feedVisible_and_publishedAt", ["feedVisible", "publishedAt"])
    .index("by_symbol_and_mergedInto", ["symbol", "mergedInto"])
    .index("by_symbol_and_mergedInto_and_publishedAt", ["symbol", "mergedInto", "publishedAt"]),

  pushSubscriptions: defineTable({
    installation: v.string(),
    endpoint: v.string(),
    keys: v.object({ auth: v.string(), p256dh: v.string() }),
    timeZone: v.string(),
    minimumSeverity: v.optional(alertSeverity),
    flushAt: v.optional(v.number()),
    batch: v.optional(v.union(v.literal("window"), v.literal("quiet"))),
  })
    .index("by_installation", ["installation"])
    .index("by_endpoint", ["endpoint"])
    .index("by_flushAt", ["flushAt"]),

  pushQueue: defineTable({
    subscriptionId: v.id("pushSubscriptions"),
    storyId: v.id("stories"),
  })
    .index("by_subscriptionId", ["subscriptionId"])
    .index("by_subscriptionId_and_storyId", ["subscriptionId", "storyId"]),

  pushReceipts: defineTable({
    subscriptionId: v.id("pushSubscriptions"),
    storyId: v.id("stories"),
  }).index("by_subscriptionId_and_storyId", ["subscriptionId", "storyId"]),

  // Yahoo key stats, cached per symbol.
  keyStats: defineTable({
    symbol: v.string(),
    marketCap: v.optional(v.number()),
    pe: v.optional(v.number()),
    volume: v.optional(v.number()),
    avgVolume: v.optional(v.number()),
    low52: v.optional(v.number()),
    high52: v.optional(v.number()),
    earningsDate: v.optional(v.number()),
    fetchedAt: v.number(),
  }).index("by_symbol", ["symbol"]),
});
