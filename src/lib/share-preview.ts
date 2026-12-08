import { ConvexHttpClient } from "convex/browser";
import { api } from "@convex/_generated/api";

export const TAPE_ORIGIN = "https://news.thefriday.xyz";
export const TAPE_TITLE = "Tape";
export const TAPE_DESCRIPTION = "Market news in one swipe.";
export const SHARE_IMAGE_SIZE = { width: 1200, height: 630 };

export async function getShareStory(id: string | undefined) {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!id || id.length > 128 || !url) return null;

  try {
    const client = new ConvexHttpClient(url, {
      fetch: (input, init) => fetch(input, { ...init, cache: "no-store", signal: AbortSignal.timeout(2000) }),
    });
    // The saved-story lookup also resolves older and merged links outside the current feed.
    const [story] = await client.query(api.app.feed, { saved: [id] });
    return story ?? null;
  } catch (error) {
    console.warn("Tape share preview lookup failed", error instanceof Error ? error.name : "unknown");
    return null;
  }
}
