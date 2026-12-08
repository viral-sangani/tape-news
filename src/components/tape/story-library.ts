const SEEN_KEY = "tape:seen:v1";
const BOOKMARK_KEY = "tape:bookmarks:v1";
const memory = new Map<string, string[]>();

export type StoryCollection = "liked" | "bookmarked";

function readIds(key: string): string[] {
  try {
    if (typeof window === "undefined") return [];
    const stored: unknown = JSON.parse(window.localStorage.getItem(key) ?? "[]");
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return memory.get(key) ?? [];
  }
}

function storeIds(key: string, ids: string[]) {
  memory.set(key, ids);
  try {
    window.localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    // The current session can still use this list if persistent storage is blocked.
  }
}

export const readSeen = () => readIds(SEEN_KEY);
export function markSeen(id: string) {
  const seen = readSeen().filter((entry) => entry !== id);
  storeIds(SEEN_KEY, [...seen, id].slice(-800));
}

export const readBookmarks = () => readIds(BOOKMARK_KEY);
export function toggleBookmark(id: string, matchingIds: string[]) {
  const saved = readBookmarks();
  const matches = new Set([id, ...matchingIds]);
  const next = saved.some((entry) => matches.has(entry)) ? saved.filter((entry) => !matches.has(entry)) : [id, ...saved];
  storeIds(BOOKMARK_KEY, next);
  return next;
}
