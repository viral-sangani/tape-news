export const SENTIMENTS = ["bullish", "bearish", "mixed", "neutral"] as const;
export const ALERT_SEVERITIES = ["medium", "high", "urgent"] as const;
export const NEWS_PRIORITIES = ["low", ...ALERT_SEVERITIES] as const;
export const NEWS_TOPICS = ["earnings", "guidance", "merger", "regulation", "analyst", "company", "market", "other"] as const;
export type Sentiment = (typeof SENTIMENTS)[number];
export type AlertSeverity = (typeof ALERT_SEVERITIES)[number];
export type NewsPriority = (typeof NEWS_PRIORITIES)[number];
export type NewsTopic = (typeof NEWS_TOPICS)[number];

export const ALERT_LABELS: Record<AlertSeverity, string> = {
  urgent: "Urgent only",
  high: "High and urgent",
  medium: "Medium and above",
};

export const SENTIMENT_LABELS: Record<Sentiment, string> = {
  bullish: "Bullish",
  bearish: "Bearish",
  mixed: "Mixed",
  neutral: "Neutral",
};

export function priorityRank(priority: NewsPriority) {
  return NEWS_PRIORITIES.indexOf(priority);
}

export function priorityFromImpact(impact: number | undefined): NewsPriority {
  return impact === 5 ? "urgent" : impact === 4 ? "high" : impact === 3 ? "medium" : "low";
}

export function sentimentFromBullets(bullets: { tone: "up" | "down" | "neutral" }[]): Sentiment {
  const up = bullets.some((bullet) => bullet.tone === "up");
  const down = bullets.some((bullet) => bullet.tone === "down");
  return up && down ? "mixed" : up ? "bullish" : down ? "bearish" : "neutral";
}

export function notificationPriority(story: {
  priority?: NewsPriority;
  impact?: number;
  coverage?: { level: string }[];
}): NewsPriority {
  const priority = story.priority ?? priorityFromImpact(story.impact);
  if (story.coverage?.length && story.coverage.every((source) => source.level === "Unconfirmed")) {
    return priorityRank(priority) > priorityRank("medium") ? "medium" : priority;
  }
  return priority;
}
