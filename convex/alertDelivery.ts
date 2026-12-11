"use node";

import { sendNotification, WebPushError } from "web-push";
import { v, type Infer } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, type ActionCtx } from "./_generated/server";
import { env } from "./lib/nodeEnv";

import { alertSeverity } from "./schema";
import { priorityRank } from "./lib/newsClassification";

const payload = v.object({ title: v.string(), body: v.string(), storyId: v.id("stories"), priority: v.optional(alertSeverity) });

const sendArgs = v.object({
  id: v.id("pushSubscriptions"),
  endpoint: v.string(),
  keys: v.object({ auth: v.string(), p256dh: v.string() }),
  notice: payload,
  attempt: v.number(),
});

async function sendPush(ctx: ActionCtx, args: Infer<typeof sendArgs>): Promise<number> {
  const { id, endpoint, keys, notice, attempt } = args;
  const subject = env.VAPID_SUBJECT;
  const publicKey = env.VAPID_PUBLIC_KEY;
  const privateKey = env.VAPID_PRIVATE_KEY;
  if (!subject || !publicKey || !privateKey) return 0;

  const recipient = await ctx.runQuery(internal.alerts.recipient, { id, endpoint, storyId: notice.storyId });
  if (!recipient) return 410;
  if (!recipient.priority || priorityRank(recipient.priority) < priorityRank(recipient.minimumSeverity)) return 0;

  try {
    const response = await sendNotification({ endpoint, keys }, JSON.stringify(notice), {
      TTL: 300, urgency: "high", timeout: 10_000,
      topic: notice.storyId.slice(0, 32),
      vapidDetails: { subject, publicKey, privateKey },
    });
    return response.statusCode;
  } catch (error) {
    const status = error instanceof WebPushError ? error.statusCode : 0;
    if (status === 404 || status === 410) await ctx.runMutation(internal.alerts.purge, { id, endpoint });
    else if ((status === 429 || status >= 500) && attempt < 2) {
      await ctx.scheduler.runAfter(60_000 * (attempt + 1), internal.alertDelivery.send, { ...args, attempt: attempt + 1 });
    } else console.warn("Web push delivery failed", status);
    return status;
  }
}

export const deliver = internalAction({
  args: { id: v.id("pushSubscriptions") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const batch = await ctx.runMutation(internal.alerts.claim, { id });
    if (!batch) return null;
    for (const notice of batch.notices) {
      const outcome = await sendPush(ctx, { id, endpoint: batch.endpoint, keys: batch.keys, notice, attempt: 0 });
      if (outcome === 404 || outcome === 410) break;
    }
    return null;
  },
});

export const send = internalAction({
  args: sendArgs.fields,
  returns: v.number(),
  handler: sendPush,
});
