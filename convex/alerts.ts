import { v } from "convex/values";
import { internal } from "./_generated/api";
import { env, internalMutation, internalQuery, mutation, query, type MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { storyMove } from "./lib/events";
import { alertSeverity } from "./schema";
import { notificationPriority, priorityRank } from "./lib/newsClassification";

const MAX_SUBSCRIPTIONS = 100;
const MAX_BATCH = 1000;
const pushKeys = v.object({ auth: v.string(), p256dh: v.string() });

function configured() {
  return env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT;
}

function alertable(story: Doc<"stories"> | null): story is Doc<"stories"> {
  return !!story && !story.discarded && !story.mergedInto && story.feedVisible !== false;
}

export const config = query({
  args: {},
  returns: v.union(v.string(), v.null()),
  handler: () => configured() ? env.VAPID_PUBLIC_KEY! : null,
});

function validatedEndpoint(endpoint: string) {
  const url = new URL(endpoint);
  const host = url.hostname;
  const path = url.pathname;
  const allowed = (host === "fcm.googleapis.com" && /^\/fcm\/send\/[\w:-]+$/.test(path))
    || (host === "updates.push.services.mozilla.com" && /^\/wpush\/v2\/[\w-]+$/.test(path))
    || (/^(?:[a-z0-9-]+\.)?push\.apple\.com$/.test(host) && /^\/Q[A-Za-z0-9_/-]+$/.test(path))
    || (/^[a-z0-9-]+\.notify\.windows\.com$/.test(host) && path.startsWith("/"));
  if (!allowed || url.protocol !== "https:" || url.username || url.password || url.port || url.hash || endpoint.length > 2048) {
    throw new Error("Unsupported push endpoint");
  }
  return url.href;
}

async function subscription(ctx: MutationCtx, installation: string) {
  if (!/^[a-f0-9]{64}$/.test(installation)) throw new Error("Invalid installation ID");
  return ctx.db.query("pushSubscriptions").withIndex("by_installation", (q) => q.eq("installation", installation)).unique();
}

export const subscribe = mutation({
  args: { installation: v.string(), endpoint: v.string(), keys: pushKeys, timeZone: v.string(), minimumSeverity: v.optional(alertSeverity) },
  returns: v.null(),
  handler: async (ctx, { installation, endpoint, keys, timeZone, minimumSeverity }) => {
    if (!configured()) throw new Error("Push is unavailable");
    const before = await subscription(ctx, installation);
    const url = validatedEndpoint(endpoint);
    if (!/^[\w-]{22}$/.test(keys.auth) || !/^B[\w-]{86}$/.test(keys.p256dh) || timeZone.length > 100) {
      throw new Error("Invalid push subscription");
    }
    new Intl.DateTimeFormat("en", { timeZone });
    const sameEndpoint = await ctx.db.query("pushSubscriptions").withIndex("by_endpoint", (q) => q.eq("endpoint", url)).unique();
    if (sameEndpoint && sameEndpoint._id !== before?._id) throw new Error("Endpoint already registered");
    if (before) {
      if (before.endpoint === url && before.timeZone === timeZone && before.keys.auth === keys.auth
        && before.keys.p256dh === keys.p256dh && (!minimumSeverity || minimumSeverity === before.minimumSeverity)) return null;
      await ctx.db.patch("pushSubscriptions", before._id, { endpoint: url, keys, timeZone, minimumSeverity: minimumSeverity ?? before.minimumSeverity });
    } else {
      const devices = await ctx.db.query("pushSubscriptions").take(MAX_SUBSCRIPTIONS);
      if (devices.length >= MAX_SUBSCRIPTIONS) throw new Error("Push capacity reached");
      await ctx.db.insert("pushSubscriptions", { installation, endpoint: url, keys, timeZone, minimumSeverity });
    }
    return null;
  },
});

export const setMinimumSeverity = mutation({
  args: { installation: v.string(), minimumSeverity: alertSeverity },
  returns: v.null(),
  handler: async (ctx, { installation, minimumSeverity }) => {
    const device = await subscription(ctx, installation);
    if (device && device.minimumSeverity !== minimumSeverity) {
      await ctx.db.patch("pushSubscriptions", device._id, { minimumSeverity });
    }
    return null;
  },
});

async function remove(ctx: MutationCtx, id: Id<"pushSubscriptions">) {
  const rows = await ctx.db.query("pushQueue").withIndex("by_subscriptionId", (q) => q.eq("subscriptionId", id)).take(MAX_BATCH);
  for (const row of rows) await ctx.db.delete("pushQueue", row._id);
  const receipts = await ctx.db.query("pushReceipts").withIndex("by_subscriptionId_and_storyId", (q) => q.eq("subscriptionId", id)).take(MAX_BATCH);
  for (const row of receipts) await ctx.db.delete("pushReceipts", row._id);
  if (rows.length === MAX_BATCH || receipts.length === MAX_BATCH) await ctx.scheduler.runAfter(0, internal.alerts.purge, { id });
}

export const unsubscribe = mutation({
  args: { installation: v.string() },
  returns: v.null(),
  handler: async (ctx, { installation }) => {
    const device = await subscription(ctx, installation);
    if (device) {
      await ctx.db.delete("pushSubscriptions", device._id);
      await remove(ctx, device._id);
    }
    return null;
  },
});

export const purge = internalMutation({
  args: { id: v.id("pushSubscriptions"), endpoint: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { id, endpoint }) => {
    if (endpoint) {
      const current = await ctx.db.get("pushSubscriptions", id);
      if (current?.endpoint !== endpoint) return null;
      await ctx.db.delete("pushSubscriptions", id);
    }
    await remove(ctx, id);
    return null;
  },
});

export const enqueue = internalMutation({
  args: { storyId: v.id("stories") },
  returns: v.null(),
  handler: async (ctx, { storyId }) => {
    if (!configured()) return null;
    const story = await ctx.db.get("stories", storyId);
    const now = Date.now();
    if (!alertable(story)) return null;
    const priority = notificationPriority(story);
    if (priority === "low") return null;
    const subscriptions = await ctx.db.query("pushSubscriptions").take(MAX_SUBSCRIPTIONS);
    for (const sub of subscriptions) {
      if (priorityRank(priority) < priorityRank(sub.minimumSeverity ?? "urgent")) continue;
      const [queued, sent] = await Promise.all([
        ctx.db.query("pushQueue").withIndex("by_subscriptionId_and_storyId", (q) => q.eq("subscriptionId", sub._id).eq("storyId", storyId)).first(),
        ctx.db.query("pushReceipts").withIndex("by_subscriptionId_and_storyId", (q) => q.eq("subscriptionId", sub._id).eq("storyId", storyId)).first(),
      ]);
      if (queued || sent) continue;
      await ctx.db.insert("pushQueue", { subscriptionId: sub._id, storyId });
      if (sub.flushAt === undefined || sub.flushAt > now || sub.batch !== undefined) {
        await ctx.db.patch("pushSubscriptions", sub._id, { flushAt: now, batch: undefined });
        await ctx.scheduler.runAfter(0, internal.alertDelivery.deliver, { id: sub._id });
      }
    }
    return null;
  },
});

export const recipient = internalQuery({
  args: { id: v.id("pushSubscriptions"), endpoint: v.string(), storyId: v.id("stories") },
  returns: v.union(v.null(), v.object({ minimumSeverity: alertSeverity, priority: v.union(alertSeverity, v.null()) })),
  handler: async (ctx, { id, endpoint, storyId }) => {
    const [row, story] = await Promise.all([ctx.db.get("pushSubscriptions", id), ctx.db.get("stories", storyId)]);
    if (!row || row.endpoint !== endpoint) return null;
    const priority = alertable(story) ? notificationPriority(story) : "low";
    return {
      minimumSeverity: row.minimumSeverity ?? "urgent",
      priority: priority === "low" ? null : priority,
    };
  },
});

export const flush = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (!configured()) return null;
    const now = Date.now();
    const devices = await ctx.db.query("pushSubscriptions").withIndex("by_flushAt", (q) => q.gt("flushAt", undefined)).take(MAX_SUBSCRIPTIONS);
    for (const device of devices) {
      if (device.flushAt === undefined) continue;
      // Release anything queued by the previous batching policy.
      if (device.batch !== undefined) await ctx.db.patch("pushSubscriptions", device._id, { flushAt: now, batch: undefined });
      else if (device.flushAt > now) continue;
      await ctx.scheduler.runAfter(0, internal.alertDelivery.deliver, { id: device._id });
    }
    return null;
  },
});

const notice = v.object({ title: v.string(), body: v.string(), storyId: v.id("stories"), priority: v.optional(alertSeverity) });

export const claim = internalMutation({
  args: { id: v.id("pushSubscriptions") },
  returns: v.union(v.null(), v.object({ endpoint: v.string(), keys: pushKeys, notices: v.array(notice) })),
  handler: async (ctx, { id }) => {
    const device = await ctx.db.get("pushSubscriptions", id);
    const now = Date.now();
    if (!device || device.flushAt === undefined || device.flushAt > now) return null;
    const rows = await ctx.db.query("pushQueue").withIndex("by_subscriptionId", (q) => q.eq("subscriptionId", id)).take(MAX_BATCH);
    await ctx.db.patch("pushSubscriptions", id, {
      flushAt: rows.length === MAX_BATCH ? now : undefined,
      batch: undefined,
    });
    for (const row of rows) await ctx.db.delete("pushQueue", row._id);
    const stories = await Promise.all([...new Set(rows.map((r) => r.storyId))].map((storyId) => ctx.db.get("stories", storyId)));
    const minimum = priorityRank(device.minimumSeverity ?? "urgent");
    const live = stories.flatMap((story) => {
      if (!alertable(story)) return [];
      const priority = notificationPriority(story);
      return priority !== "low" && priorityRank(priority) >= minimum ? [{ story, priority }] : [];
    }).sort((a, b) => priorityRank(b.priority) - priorityRank(a.priority) || b.story.publishedAt - a.story.publishedAt);
    if (!live.length) return null;
    const notices = [];
    for (const { story, priority } of live) {
      await ctx.db.insert("pushReceipts", { subscriptionId: id, storyId: story._id });
      const asset = await ctx.db.query("assets").withIndex("by_symbol", (q) => q.eq("symbol", story.symbol)).unique();
      const change = storyMove(story, asset);
      const move = change == null ? "" : ` ${change < 0 ? "▼" : "▲"}${Math.abs(change).toFixed(1)}%`;
      const label = priority === "urgent" ? "Urgent · " : priority === "high" ? "High priority · " : "";
      notices.push({ title: story.symbol + move, body: label + story.title, storyId: story._id, priority });
    }
    return { endpoint: device.endpoint, keys: device.keys, notices };
  },
});
