import { NEWS_TOPICS, type NewsTopic } from "@convex/lib/newsClassification";
import type { Story } from "./types";

const KEY = "tape:story-likes:v1";
const BAND = 30 * 60_000;
export type StoryLike = { id: string; symbol: string; topic: NewsTopic };
let memory: StoryLike[] = [];

export function readStoryLikes(): StoryLike[] {
  try {
    if (typeof window === "undefined") return [];
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((row): row is StoryLike =>
      row !== null && typeof row === "object" && typeof row.id === "string"
      && typeof row.symbol === "string" && NEWS_TOPICS.some((topic) => topic === row.topic)) : [];
  } catch {
    return memory;
  }
}

export function saveStoryLike(story: Story, liked: boolean, matchingIds: string[] = []) {
  const matches = new Set([story.id, ...matchingIds]);
  const likes = readStoryLikes().filter((entry) => !matches.has(entry.id));
  if (liked) likes.unshift({ id: story.id, symbol: story.symbol, topic: story.topic });
  memory = likes.slice(0, 300);
  try {
    localStorage.setItem(KEY, JSON.stringify(memory));
  } catch {
    // Keep feedback for the current session if storage is blocked.
  }
  return memory;
}

export function personalizeUnread(stories: Story[], likes: StoryLike[]) {
  if (stories.length < 3 || !likes.length) return stories;
  const symbols = new Map<string, number>();
  const topics = new Map<NewsTopic, number>();
  for (const { symbol, topic } of likes.slice(0, 50)) {
    symbols.set(symbol, (symbols.get(symbol) ?? 0) + 2);
    if (topic !== "other") topics.set(topic, (topics.get(topic) ?? 0) + 1);
  }
  const anchor = stories[0].publishedAt;
  const band = (story: Story) => Math.floor((anchor - story.publishedAt) / BAND);
  const score = (story: Story) => (symbols.get(story.symbol) ?? 0) + (topics.get(story.topic) ?? 0);
  return [stories[0], ...stories.slice(1).sort((a, b) => band(a) - band(b) || score(b) - score(a))];
}
