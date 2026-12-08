import { v } from "convex/values";
import { internal } from "./_generated/api";
import { env, internalMutation } from "./_generated/server";

export const run = internalMutation({
  args: { job: v.union(v.literal("tokens"), v.literal("quotes"), v.literal("closes"), v.literal("news"), v.literal("universe"), v.literal("alerts")) },
  returns: v.null(),
  handler: async (ctx, { job }) => {
    if (env.TAPE_CRONS_ENABLED === "false") return null;
    switch (job) {
      case "tokens": await ctx.scheduler.runAfter(0, internal.market.refreshTokenPrices, {}); break;
      case "quotes": await ctx.scheduler.runAfter(0, internal.market.refreshQuotes, {}); break;
      case "closes": await ctx.scheduler.runAfter(0, internal.market.refreshCloses, { limit: 15 }); break;
      case "news": await ctx.scheduler.runAfter(0, internal.news.poll, { limit: 6 }); break;
      case "universe": await ctx.scheduler.runAfter(0, internal.market.syncUniverse, {}); break;
      case "alerts": await ctx.scheduler.runAfter(0, internal.alerts.flush, {}); break;
    }
    return null;
  },
});
