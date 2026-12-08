import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { env, internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import schema, { coverageSource, jevReview, newsInput, newsPriority, newsTopic, publicTimeKind, sentiment, tone } from "./schema";
import { articleUrl, EVENT_LOOKBACK, legacyCoverage, mergeCoverage } from "./lib/events";
import { notificationPriority, priorityRank } from "./lib/newsClassification";

export const edgarContact = internalQuery({
  args: {},
  returns: v.union(v.string(), v.null()),
  handler: () => {
    const email = env.SEC_CONTACT_EMAIL?.trim();
    return email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
  },
});

export const rotate = internalMutation({
  args: { limit: v.number() },
  returns: v.array(v.object({ symbol: v.string(), name: v.string(), change1d: v.optional(v.number()) })),
  handler: async (ctx, { limit }) => {
    const stocks = await ctx.db.query("assets")
      .withIndex("by_active_and_isEtf_and_newsCheckedAt", (q) => q.eq("active", true).eq("isEtf", false))
      .take(Math.max(1, Math.min(12, limit)));
    const now = Date.now();
    for (const stock of stocks) await ctx.db.patch("assets", stock._id, { newsCheckedAt: now });
    return stocks.map(({ symbol, name, change1d }) => ({ symbol, name, change1d }));
  },
});

async function scheduleSymbols(ctx: MutationCtx, symbols: Set<string>) {
  for (const symbol of symbols) await ctx.scheduler.runAfter(0, internal.ai.processNews, { symbol });
}

export const enqueue = internalMutation({
  args: { items: v.array(newsInput) },
  returns: v.number(),
  handler: async (ctx, { items }) => {
    const symbols = new Set<string>();
    let inserted = 0;
    for (const item of items) {
      const seen = await ctx.db.query("newsItems").withIndex("by_newsId", (q) => q.eq("newsId", item.newsId)).unique();
      if (seen) continue;
      await ctx.db.insert("newsItems", { ...item, link: articleUrl(item.link), status: "pending" });
      symbols.add(item.symbol);
      inserted++;
    }
    await scheduleSymbols(ctx, symbols);
    return inserted;
  },
});

export const take = internalMutation({
  args: { symbol: v.string() },
  returns: v.union(v.null(), v.object({
    item: schema.doc("newsItems"), asset: schema.doc("assets"), candidates: v.array(schema.doc("stories")), lease: v.number(),
    jev: v.optional(v.object({ key: v.string(), mode: v.union(v.literal("shadow"), v.literal("active")) })),
  })),
  handler: async (ctx, { symbol }) => {
    const asset = await ctx.db.query("assets").withIndex("by_symbol", (q) => q.eq("symbol", symbol)).unique();
    const now = Date.now();
    if (!asset || asset.isEtf || (asset.newsLeaseUntil ?? 0) > now) return null;
    const item = await ctx.db.query("newsItems")
      .withIndex("by_symbol_and_status_and_publishedAt", (q) => q.eq("symbol", symbol).eq("status", "pending"))
      .first();
    if (!item) return null;
    if ((item.leaseAttempts ?? 0) >= 2) {
      await ctx.db.patch("newsItems", item._id, { status: "failed" });
      await ctx.db.patch("assets", asset._id, { newsLeaseUntil: undefined });
      await ctx.scheduler.runAfter(0, internal.ai.processNews, { symbol });
      return null;
    }
    await ctx.db.patch("newsItems", item._id, { leaseAttempts: (item.leaseAttempts ?? 0) + 1 });
    const candidates = await ctx.db.query("stories")
      .withIndex("by_symbol_and_mergedInto_and_publishedAt", (q) => q.eq("symbol", symbol).eq("mergedInto", undefined)
        .gte("publishedAt", item.publishedAt - EVENT_LOOKBACK).lte("publishedAt", item.publishedAt + EVENT_LOOKBACK))
      .order("desc").take(30);
    const lease = now + 3 * 60_000;
    await ctx.db.patch("assets", asset._id, { newsLeaseUntil: lease });
    await ctx.scheduler.runAt(lease, internal.ai.processNews, { symbol });
    const key = env.OPENROUTER_API_KEY?.trim();
    return {
      item, asset, candidates: candidates.filter((s) => s.impact !== undefined && !s.discarded), lease,
      ...(key ? { jev: { key, mode: env.JEV_MODE ?? "shadow" as const } } : {}),
    };
  },
});

const card = v.object({
  title: v.string(),
  summary: v.string(),
  bullets: v.array(v.object({ text: v.string(), tone })),
  impact: v.number(),
  sentiment: v.optional(sentiment),
  priority: v.optional(newsPriority),
  topic: v.optional(newsTopic),
  source: coverageSource,
  mergeInto: v.optional(v.id("stories")),
  referencePrice: v.optional(v.number()),
  publishedAt: v.number(),
  publicTimeKind: v.optional(publicTimeKind),
  imageUrl: v.optional(v.string()),
  model: v.string(),
});

export const finish = internalMutation({
  args: {
    itemId: v.id("newsItems"),
    assetId: v.id("assets"),
    lease: v.number(),
    result: v.union(v.null(), card),
    failed: v.optional(v.boolean()),
    jev: v.optional(jevReview),
  },
  returns: v.null(),
  handler: async (ctx, { itemId, assetId, lease, result, failed, jev }) => {
    const [item, asset] = await Promise.all([ctx.db.get("newsItems", itemId), ctx.db.get("assets", assetId)]);
    if (!item || item.status !== "pending" || asset?.newsLeaseUntil !== lease) return null;
    const original = await ctx.db.query("stories").withIndex("by_newsId", (q) => q.eq("newsId", item.newsId)).unique();
    if (result) {
      const match = result.mergeInto ? await ctx.db.get("stories", result.mergeInto) : null;
      const target = match?.symbol === item.symbol && !match.mergedInto ? match : original;
      const sources = target ? target.coverage ?? legacyCoverage(target) : [];
      const coverage = mergeCoverage(sources, result.source);
      const earlier = !target || result.publishedAt < target.publishedAt;
      const impact = result.impact;
      const priority = notificationPriority({ priority: result.priority ?? target?.priority, impact, coverage });
      const alertPriority = target?.alertPriority ?? (target?.urgentAt ? "urgent" : "low");
      const alert = !item.rescore && impact >= 3 && priorityRank(priority) > priorityRank(alertPriority);
      const fields = {
        symbol: item.symbol,
        title: result.title,
        summary: result.summary,
        bullets: result.bullets,
        publishedAt: earlier ? result.publishedAt : target.publishedAt,
        publicTimeKind: earlier ? result.publicTimeKind
          : result.publishedAt === target.publishedAt && result.publicTimeKind === "published"
            ? "published" : target.publicTimeKind,
        referencePrice: earlier ? result.referencePrice : target.referencePrice ?? (target.publishedAt === result.publishedAt ? result.referencePrice : undefined),
        overnightReferenceCheckedFor: earlier ? undefined : target.overnightReferenceCheckedFor,
        imageUrl: target?.imageUrl ?? result.imageUrl,
        model: result.model,
        impact,
        sentiment: result.sentiment ?? target?.sentiment,
        priority: result.priority ?? target?.priority,
        topic: result.topic ?? target?.topic,
        alertPriority: alert ? priority : alertPriority,
        coverage,
        feedVisible: impact >= 3,
        discarded: undefined,
        urgentAt: target?.urgentAt ?? (alert && priority === "urgent" ? Date.now() : undefined),
      };
      let storyId;
      if (target) {
        storyId = target._id;
        await ctx.db.patch("stories", storyId, fields);
        if (original && original._id !== storyId) {
          await ctx.db.patch("stories", original._id, { mergedInto: storyId, feedVisible: false });
        }
      } else {
        storyId = await ctx.db.insert("stories", {
          ...fields,
          newsId: item.newsId,
          headline: item.headline,
          publisher: item.publisher,
          link: item.link,
        });
      }
      if (alert) await ctx.scheduler.runAfter(0, internal.alerts.enqueue, { storyId });
    } else if (!failed && original) {
      await ctx.db.patch("stories", original._id, { discarded: true, feedVisible: false });
    }
    await ctx.db.patch("newsItems", itemId, { status: failed ? "failed" : result ? "done" : "skipped", ...(jev ? { jevReview: jev } : {}) });
    await ctx.db.patch("assets", assetId, { newsLeaseUntil: undefined });
    await ctx.scheduler.runAfter(0, internal.ai.processNews, { symbol: item.symbol });
    return null;
  },
});

export const hasRecentEvent = internalQuery({
  args: { symbol: v.string(), since: v.number() },
  returns: v.boolean(),
  handler: async (ctx, { symbol, since }) => {
    const rows = await ctx.db.query("stories")
      .withIndex("by_symbol_and_mergedInto_and_publishedAt", (q) => q.eq("symbol", symbol).eq("mergedInto", undefined).gte("publishedAt", since))
      .take(25);
    return rows.some((s) => !s.discarded);
  },
});

export const rescoreRecent = internalMutation({
  args: { since: v.number(), paginationOpts: paginationOptsValidator },
  returns: v.object({ queued: v.number(), isDone: v.boolean(), cursor: v.string() }),
  handler: async (ctx, { since, paginationOpts }) => {
    const { page: rows, isDone, continueCursor } = await ctx.db.query("stories")
      .withIndex("by_publishedAt", (q) => q.gte("publishedAt", since))
      .paginate(paginationOpts);
    const todo = rows.filter((s) => !s.coverage && !s.mergedInto && !s.discarded);
    const symbols = new Set<string>();
    let queued = 0;
    for (const story of todo) {
      const asset = await ctx.db.query("assets").withIndex("by_symbol", (q) => q.eq("symbol", story.symbol)).unique();
      if (!asset || asset.isEtf) continue;
      const item = await ctx.db.query("newsItems").withIndex("by_newsId", (q) => q.eq("newsId", story.newsId)).unique();
      if (item?.rescore && item.status !== "failed") continue;
      if (item) await ctx.db.patch("newsItems", item._id, { rescore: true, leaseAttempts: undefined, status: "pending" });
      else await ctx.db.insert("newsItems", {
        newsId: story.newsId, symbol: story.symbol, headline: story.headline, publisher: story.publisher,
        link: story.link, publishedAt: story.publishedAt, imageUrl: story.imageUrl, rescore: true, status: "pending",
      });
      symbols.add(story.symbol);
      queued++;
    }
    await scheduleSymbols(ctx, symbols);
    return { queued, isDone, cursor: continueCursor };
  },
});

export const metrics = internalQuery({
  args: { since: v.number() },
  returns: v.object({
    scanned: v.number(), merged: v.number(), discarded: v.number(), scored: v.number(), feed: v.number(),
    sources: v.number(), byTicker: v.record(v.string(), v.number()), rescoring: v.number(), failedRescores: v.number(),
  }),
  handler: async (ctx, { since }) => {
    const rows = await ctx.db.query("stories").withIndex("by_publishedAt", (q) => q.gte("publishedAt", since)).take(1000);
    const byTicker: Record<string, number> = {};
    let merged = 0;
    let discarded = 0;
    let scored = 0;
    let feed = 0;
    let sources = 0;
    let rescoring = 0;
    let failedRescores = 0;
    for (const s of rows) {
      if (s.mergedInto) { merged++; continue; }
      if (s.discarded) { discarded++; continue; }
      if (s.impact === undefined) {
        const item = await ctx.db.query("newsItems").withIndex("by_newsId", (q) => q.eq("newsId", s.newsId)).unique();
        if (item?.rescore && item.status === "pending") rescoring++;
        if (item?.rescore && item.status === "failed") failedRescores++;
      } else scored++;
      const asset = await ctx.db.query("assets").withIndex("by_symbol", (q) => q.eq("symbol", s.symbol)).unique();
      if (asset?.isEtf) continue;
      byTicker[s.symbol] = (byTicker[s.symbol] ?? 0) + 1;
      sources += s.coverage?.length ?? 1;
      if (s.feedVisible !== false) feed++;
    }
    return { scanned: rows.length, merged, discarded, scored, feed, sources, byTicker, rescoring, failedRescores };
  },
});
