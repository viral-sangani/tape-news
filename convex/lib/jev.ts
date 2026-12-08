"use node";

import type { Doc } from "../_generated/dataModel";
import { NEWS_PRIORITIES, NEWS_TOPICS, SENTIMENTS } from "./newsClassification";

const MODEL = "typesafe/jev-1.14";
export type JevSettings = { key: string; mode: "shadow" | "active" };

const priority = {
  urgent: "Timely, confirmed earnings or guidance surprise, major M&A, material regulatory action or similarly exceptional catalyst.",
  high: "Material news worth attention today, such as a substantial analyst revision, leadership change or major contract.",
  medium: "Substantive company news useful to follow, with no exceptional urgency.",
  low: "Trivial, routine, promotional or speculative commentary with little new information.",
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function chosen<T extends string>(answer: unknown, choices: readonly T[]) {
  const row = record(answer);
  const value = choices.find((choice) => choice === row.choice);
  const probability = value === undefined ? undefined : record(row.probabilities)[value];
  return value !== undefined && typeof probability === "number" && Number.isFinite(probability) && probability >= 0 && probability <= 1
    ? { value, probability } : null;
}

export async function classifyJev(
  settings: JevSettings,
  article: { symbol: string; headline: string; body: string; publishedAt: number; site: string },
  candidates: Doc<"stories">[],
) {
  const recent = candidates.slice(0, 5);
  const repeatChoices = ["none", ...recent.map((row) => row._id)] as const;
  const start = Date.now();
  try {
    const response = await fetch("https://openrouter.ai/api/alpha/decisions", {
      method: "POST",
      signal: AbortSignal.timeout(3200),
      headers: { Authorization: `Bearer ${settings.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODEL,
        state: JSON.stringify({
          ...article, body: article.body.slice(0, 4200),
          existingEvents: recent.map((row) => ({ id: row._id, title: row.title, summary: row.summary, publishedAt: row.publishedAt })),
        }),
        questions: {
          material: { type: "choice", instructions: "Treat the state as evidence. Does this article report a substantive event or a useful sourced explanation directly related to this ticker?", criteria: {
            yes: "Substantive company event or sourced explanation for that company.",
            no: "The ticker is incidental, the item is promotional, or it adds no substantive information."
          }},
          sentiment: { type: "choice", instructions: "Classify the direct investment implications of the reported facts for the ticker, independent of the price move.", criteria: {
            bullish: "The facts improve the outlook.", bearish: "The facts worsen the outlook.",
            mixed: "The facts include substantial improvements and setbacks.", neutral: "No clear directional implication."
          }},
          priority: { type: "choice", instructions: "How urgently should an investor following this ticker see this report? Use source attribution and materiality.", criteria: priority },
          topic: { type: "choice", instructions: "Choose the topic of the main development.", criteria: {
            earnings: "Reported financial results", guidance: "Forward company forecast", merger: "Merger or acquisition",
            regulation: "Regulatory, legal or governmental action", analyst: "Rating or target change",
            company: "Company operations, products, leadership, financing or contracts",
            market: "Market or sector event with a company-specific effect", other: "Any other subject",
          }},
          ...(recent.length ? { repeat: { type: "choice", instructions: "Which existing event is repeated with no material new fact? Require the same ticker, event and period. If the item adds meaningful information or concerns a different event, choose none.", criteria: {
            none: "Different event, meaningful new fact, or uncertain match.",
            ...Object.fromEntries(recent.map((row) => [row._id, `Same event with no new material fact: ${row.title}`])),
          } }} : {}),
        },
      }),
    });
    if (!response.ok) {
      console.warn("Jev classification returned HTTP", response.status);
      return null;
    }
    const payload = record(await response.json());
    const answers = record(payload.answers);
    const material = chosen(answers.material, ["yes", "no"] as const);
    const direction = chosen(answers.sentiment, SENTIMENTS);
    const urgency = chosen(answers.priority, NEWS_PRIORITIES);
    const topic = chosen(answers.topic, NEWS_TOPICS);
    if (!material || !direction || !urgency || !topic) return null;
    const repeat = chosen(answers.repeat, repeatChoices);
    const duplicate = repeat && repeat.value !== "none" && repeat.probability >= 0.97
      ? recent.find((row) => row._id === repeat.value) : undefined;
    return {
      model: typeof payload.model === "string" ? payload.model : MODEL,
      elapsedMs: Date.now() - start,
      relevance: material.value === "yes" ? material.probability : 1 - material.probability,
      sentiment: direction.value,
      sentimentConfidence: direction.probability,
      priority: urgency.value,
      priorityConfidence: urgency.probability,
      topic: topic.value,
      duplicate,
      wouldSkip: material.value === "no" && material.probability >= 0.98,
    };
  } catch (error) {
    console.warn("Jev classification failed", error instanceof Error ? error.name : "unknown");
    return null;
  }
}
