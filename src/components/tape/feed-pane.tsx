import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useConvex, useQueries, useQuery } from "convex/react";
import { ConvexHttpClient } from "convex/browser";
import { animate, motion, useMotionValue, type PanInfo } from "motion/react";
import { ArrowDown, Bookmark, CircleCheck, Heart, LoaderCircle } from "lucide-react";
import { api } from "@convex/_generated/api";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { StoryCard, TopBar } from "./story-card";
import type { Story } from "./types";
import { markSeen, readSeen, type StoryCollection } from "./story-library";
import { useFeedPrefetch } from "./feed-prefetch";
import { useNow } from "./story-time";
import { personalizeUnread, type StoryLike } from "./story-feedback";

type Layout = { order: string[]; start: number };

function initialLayout(stories: Story[], showSeen: boolean, likes: StoryLike[] = []): Layout {
  const ids: string[] = stories.map((s) => s.id);
  if (showSeen) return { order: ids, start: 0 };
  const seen = new Set(readSeen());
  const unread = stories.filter((story) => !seen.has(story.id));
  return { order: personalizeUnread(unread, likes).map((story) => story.id), start: 0 };
}

function updateLayout(previous: Layout, stories: Story[], index: number, showSeen: boolean, likes: StoryLike[]): Layout {
  const fresh = initialLayout(stories, showSeen, likes);
  const current = previous.order[index];
  const available = new Set(stories.map((story) => story.id as string));
  const visited = previous.order.slice(0, index + 1).filter((id) => available.has(id));
  const known = new Set(visited);
  const start = current && available.has(current) ? visited.length - 1 : visited.length;
  return { order: [...visited, ...fresh.order.filter((id) => !known.has(id))], start };
}

function useHeight(ref: React.RefObject<HTMLElement | null>) {
  const [h, setH] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setH(e.contentRect.height));
    ro.observe(el);
    setH(el.clientHeight);
    return () => ro.disconnect();
  }, [ref]);
  return h;
}

const SPRING = { type: "spring", stiffness: 340, damping: 36, mass: 0.9 } as const;
const WINDOW = 2; // cards rendered above/below the current one
const REFRESH_THRESHOLD = 90;
const READ_DWELL_MS = 5000;
type PullState = "idle" | "pulling" | "ready" | "refreshing" | "updated" | "error";
const pullLabel = {
  pulling: "Pull to refresh",
  ready: "Release to refresh",
  refreshing: "Refreshing",
  updated: "Feed refreshed",
  error: "Couldn't refresh",
};

// ---------- Feed (a one-card-per-screen pager, no scrolling) ----------

type Props = {
  filter: string | null;
  focus: { id: string } | null;
  visible: boolean;
  collection: StoryCollection | null;
  bookmarks: string[];
  likes: StoryLike[];
  onLike: (story: Story, liked: boolean) => void;
  onToggleBookmark: (story: Story) => void;
  onClearFilter: () => void;
  onActive: (s: Story | null) => void;
  onOpenDetail: () => void;
};

export function FeedPane({
  filter, focus, visible, collection, bookmarks, likes, onLike, onToggleBookmark,
  onClearFilter, onActive, onOpenDetail,
}: Props) {
  const inLibrary = collection !== null;
  const convex = useConvex();
  const feed = useQuery(api.app.feed, inLibrary ? "skip" : { symbol: filter ?? undefined, focus: focus?.id });
  const [refreshSnapshot, setRefreshSnapshot] = useState<{ before: typeof feed; updated: Story[] } | null>(null);
  const [pull, setPull] = useState<PullState>("idle");
  const refreshInFlight = useRef<AbortController | null>(null);
  useEffect(() => () => refreshInFlight.current?.abort(), []);
  useEffect(() => {
    if (pull !== "updated" && pull !== "error") return;
    const timer = window.setTimeout(() => setPull("idle"), pull === "error" ? 1800 : 850);
    return () => window.clearTimeout(timer);
  }, [pull]);
  const collectionIds = useMemo(() => collection === "liked" ? likes.map((like) => like.id) : bookmarks, [collection, likes, bookmarks]);
  const collectionQueries = useMemo(() => inLibrary ? Object.fromEntries(
    Array.from({ length: Math.ceil(collectionIds.length / 50) }, (_, page) => [
      String(page), { query: api.app.feed, args: { saved: collectionIds.slice(page * 50, (page + 1) * 50) } },
    ]),
  ) : {}, [inLibrary, collectionIds]);
  const results = useQueries(collectionQueries) as Record<string, Story[] | Error | undefined>;
  const collectionStories = useMemo(() => {
    const pages = Object.values(results);
    const error = pages.find((page) => page instanceof Error);
    if (error) throw error;
    if (pages.some((page) => page === undefined)) return undefined;
    const stories = pages.flatMap((page) => Array.isArray(page) ? page : []);
    const unique = new Map<string, Story>();
    for (const story of stories) {
      const prior = unique.get(story.id);
      unique.set(story.id, prior ? { ...prior, savedIds: [...prior.savedIds, ...story.savedIds] } : story);
    }
    return [...unique.values()];
  }, [results]);
  const stories = inLibrary ? collectionStories : refreshSnapshot && refreshSnapshot.before === feed ? refreshSnapshot.updated : feed;
  const bookmarked = useMemo(() => new Set(bookmarks), [bookmarks]);
  const frame = useRef<HTMLDivElement>(null);
  const H = useHeight(frame);
  const y = useMotionValue(0);
  const now = useNow();

  const [index, setIndex] = useState(0);
  const [layout, setLayout] = useState<Layout | null>(null);
  const [lastStories, setLastStories] = useState<Story[] | undefined>(undefined);
  const [lastLikes, setLastLikes] = useState(likes);
  const likedIds = useMemo(() => new Set(likes.map((like) => like.id)), [likes]);

  const [handledFocus, setHandledFocus] = useState<typeof focus>(null);
  const [jump, setJump] = useState(0);
  const [replay, setReplay] = useState(false);
  const focusedId = stories?.find((story) => story.focused)?.id;
  const [resume, setResume] = useState(0);
  const [handledResume, setHandledResume] = useState(0);
  useEffect(() => {
    if (!visible || filter || inLibrary) return;
    const reopen = () => {
      if (document.visibilityState === "visible") {
        setReplay(false);
        setResume((value) => value + 1);
      }
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) reopen();
    };
    document.addEventListener("visibilitychange", reopen);
    window.addEventListener("pageshow", restore);
    return () => {
      document.removeEventListener("visibilitychange", reopen);
      window.removeEventListener("pageshow", restore);
    };
  }, [visible, filter, inLibrary]);

  // Keep the card in view while live coverage changes and queue new stories next.
  const applyFocus = focus !== handledFocus && (focus === null || focusedId !== undefined);
  const reopening = resume !== handledResume;
  if (stories && (stories !== lastStories || likes !== lastLikes || applyFocus || reopening)) {
    setLastStories(stories);
    setLastLikes(likes);
    if (reopening) setHandledResume(resume);
    const next = layout && !reopening ? updateLayout(layout, stories, index, inLibrary || replay, likes) : initialLayout(stories, inLibrary, likes);
    let target = next.start;
    if (applyFocus) {
      setHandledFocus(focus);
      if (focusedId) {
        next.order = [focusedId, ...next.order.filter((id) => id !== focusedId)];
        target = 0;
      }
    }
    setLayout(next);
    if (target !== index) {
      setIndex(target);
      setJump((previous) => previous + 1);
    }
  }

  const byId = useMemo(() => new Map((stories ?? []).map((s) => [s.id as string, s])), [stories]);
  const ordered = useMemo(
    () => (layout?.order ?? []).map((id) => byId.get(id)).filter((s): s is Story => !!s),
    [layout, byId],
  );
  const pages = ordered.length + 1; // + the end card
  useFeedPrefetch(visible, ordered[index], ordered[index + 1], ordered[index + 2], ordered[index + 3]);

  const readingId = visible && H > 0 ? ordered[index]?.id : undefined;
  useEffect(() => {
    if (!readingId || readSeen().includes(readingId)) return;
    let timer: number | undefined;
    const canRead = () => document.visibilityState === "visible" && !document.querySelector("dialog[open]");
    const sync = () => {
      window.clearTimeout(timer);
      if (canRead()) {
        timer = window.setTimeout(() => {
          if (!canRead()) return;
          markSeen(readingId);
          stop();
        }, READ_DWELL_MS);
      }
    };
    const dialogs = new MutationObserver(sync);
    dialogs.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["open"] });
    document.addEventListener("visibilitychange", sync);
    const stop = () => {
      window.clearTimeout(timer);
      dialogs.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
    sync();
    return stop;
  }, [readingId]);

  async function refresh() {
    if (refreshInFlight.current) return;
    const controller = new AbortController();
    refreshInFlight.current = controller;
    setPull("refreshing");
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    try {
      const client = new ConvexHttpClient(convex.url, {
        fetch: (input, init) => fetch(input, { ...init, cache: "no-store", signal: controller.signal }),
      });
      const updated = await client.query(api.app.feed, { symbol: filter ?? undefined, focus: focus?.id });
      setRefreshSnapshot({ before: feed, updated });
      setReplay(false);
      setResume((value) => value + 1);
      setPull("updated");
    } catch {
      setPull("error");
    } finally {
      window.clearTimeout(timeout);
      refreshInFlight.current = null;
    }
  }

  // Jump to the current card on first load, which restores the position, and on resize.
  const ready = !!layout;
  useLayoutEffect(() => {
    if (ready && H) y.jump(-index * H);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on ready/size changes; moves animate in goTo
  }, [ready, H, jump]);

  const goTo = useCallback(
    (next: number) => {
      const i = Math.max(0, Math.min(pages - 1, next));
      if (i !== index && ordered[index] && !inLibrary) markSeen(ordered[index].id);
      setIndex(i);
      animate(y, -i * H, SPRING);
    },
    [pages, index, ordered, inLibrary, H, y],
  );

  useEffect(() => {
    onActive(ordered[index] ?? null);
  }, [ordered, index, onActive]);

  // Vertical drag. The parent handles sideways swipes, so lock to the axis the finger moves along first.
  const axis = useRef<"x" | "y" | null>(null);
  const canPull = visible && !inLibrary && stories !== undefined && index === 0;
  const resetPull = () => setPull((state) => state === "pulling" || state === "ready" ? "idle" : state);
  const onPanStart = () => {
    axis.current = null;
  };
  const onPan = (_: PointerEvent, info: PanInfo) => {
    if (!axis.current) {
      if (Math.abs(info.offset.x) < 6 && Math.abs(info.offset.y) < 6) return;
      axis.current = Math.abs(info.offset.y) > Math.abs(info.offset.x) ? "y" : "x";
    }
    if (axis.current !== "y") return;
    let dy = info.offset.y;
    const atStart = index === 0 && dy > 0;
    const atEnd = index === pages - 1 && dy < 0;
    if (atStart || atEnd) dy *= 0.3; // rubber band at the ends
    if (canPull && atStart && info.offset.y >= 24 && !refreshInFlight.current) {
      setPull(info.offset.y >= REFRESH_THRESHOLD ? "ready" : "pulling");
    } else {
      resetPull();
    }
    y.set(-index * H + dy);
  };
  const onPanEnd = (event: PointerEvent, info: PanInfo) => {
    if (axis.current !== "y") return;
    const { offset, velocity } = info;
    resetPull();
    if (event.type === "pointercancel") {
      goTo(index);
      return;
    }
    if (canPull && offset.y >= REFRESH_THRESHOLD) {
      goTo(index);
      void refresh();
      return;
    }
    if (offset.y < -H * 0.16 || velocity.y < -420) goTo(index + 1);
    else if (offset.y > H * 0.16 || velocity.y > 420) goTo(index - 1);
    else goTo(index);
    if (typeof navigator !== "undefined") navigator.vibrate?.(4);
  };

  // On desktop, one wheel or trackpad gesture or one arrow key moves one card.
  const wheelLock = useRef(0);
  const onWheel = (e: React.WheelEvent) => {
    if (Math.abs(e.deltaY) < 24 || Date.now() < wheelLock.current) return;
    wheelLock.current = Date.now() + 550;
    goTo(index + (e.deltaY > 0 ? 1 : -1));
  };
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest("dialog[open]")) return;
      if (e.key === "ArrowDown") goTo(index + 1);
      if (e.key === "ArrowUp") goTo(index - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goTo, index, visible]);

  const loading = stories === undefined || !layout;
  const replayStories = () => {
    if (!stories) return;
    setReplay(true);
    setLayout(initialLayout(stories, true));
    setIndex(0);
    setJump((previous) => previous + 1);
  };
  const total = ordered.length;
  const from = Math.max(0, index - WINDOW);
  const to = Math.min(pages - 1, index + WINDOW);

  return (
    <motion.div
      ref={frame}
      className="relative h-full overflow-hidden overscroll-none"
      style={{ touchAction: "none" }}
      onPanStart={onPanStart}
      onPan={onPan}
      onPanEnd={onPanEnd}
      onWheel={onWheel}
    >
      {loading ? (
        <FeedSkeleton filter={filter} collection={collection} onClearFilter={onClearFilter} />
      ) : (
        <motion.div className="absolute inset-0" style={{ y }}>
          {Array.from({ length: to - from + 1 }, (_, k) => from + k).map((i) => (
            <div key={i < total ? ordered[i].id : "end"} inert={i !== index} className="absolute inset-x-0" style={{ top: i * H, height: H }}>
              {i < total ? (
                <StoryCard
                  story={ordered[i]}
                  collection={collection}
                  bookmarked={bookmarked.has(ordered[i].id) || ordered[i].savedIds.some((id) => bookmarked.has(id))}
                  liked={likedIds.has(ordered[i].id) || ordered[i].savedIds.some((id) => likedIds.has(id))}
                  onLike={(liked) => onLike(ordered[i], liked)}
                  onToggleBookmark={() => onToggleBookmark(ordered[i])}
                  active={i === index}
                  near={Math.abs(i - index) <= 1}
                  now={now}
                  filter={filter}
                  onOpenDetail={onOpenDetail}
                  onClearFilter={onClearFilter}
                />
              ) : (
                <EndCard
                  filter={filter}
                  empty={stories?.length === 0}
                  active={index >= total}
                  collection={collection}
                  onClearFilter={onClearFilter}
                  onAction={inLibrary || filter ? onClearFilter : replayStories}
                />
              )}
            </div>
          ))}
        </motion.div>
      )}
      {pull !== "idle" && (
        <div role="status" className="pointer-events-none absolute inset-x-0 top-[calc(max(env(safe-area-inset-top),12px)+48px)] z-20 flex justify-center">
          <div className="flex items-center gap-2 rounded-full border bg-background px-3 py-2 text-xs font-medium text-foreground shadow-sm">
            {pull === "refreshing" ? <LoaderCircle className="size-4 motion-safe:animate-spin" /> :
              (pull === "pulling" || pull === "ready") && <ArrowDown className={pull === "ready" ? "size-4 rotate-180" : "size-4"} />}
            {pullLabel[pull]}
          </div>
        </div>
      )}
    </motion.div>
  );
}

function FeedSkeleton({
  filter,
  collection,
  onClearFilter,
}: {
  filter: string | null;
  collection: StoryCollection | null;
  onClearFilter: () => void;
}) {
  return (
    <div className="flex h-full flex-col">
      <div className="relative h-[42%] bg-tile">
        <TopBar filter={filter} collection={collection} onClearFilter={onClearFilter} />
      </div>
      <div className="flex flex-col gap-4 px-5 pt-5">
        <Skeleton className="h-11 w-56 rounded-xl" />
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-3/4" />
        <Skeleton className="mt-2 h-24 w-full" />
      </div>
    </div>
  );
}

function EndCard({
  filter,
  collection,
  onClearFilter,
  empty,
  active,
  onAction,
}: {
  filter: string | null;
  collection: StoryCollection | null;
  empty: boolean;
  active: boolean;
  onAction: () => void;
  onClearFilter: () => void;
}) {
  const collectionName = collection === "liked" ? "liked posts" : "bookmarked posts";
  const title = collection ? (empty ? `No ${collectionName}` : `End of ${collectionName}`)
    : filter ? (empty ? `No ${filter} stories yet` : `That's all for ${filter}`)
    : empty ? "Writing the first stories" : "You're caught up";
  const body = collection
    ? empty && (collection === "liked" ? "Tap the heart on a story to see it here." : "Tap the bookmark on a story to see it here.")
    : "New stories show up here when they come in.";
  const CollectionIcon = collection === "liked" ? Heart : Bookmark;
  return (
    <div className="relative flex h-full flex-col items-center justify-center gap-4 bg-background px-10 text-center">
      {active && (
        <div className="absolute inset-x-0 top-0">
          <TopBar filter={filter} collection={collection} onClearFilter={onClearFilter} />
        </div>
      )}
      <motion.div
        initial={{ scale: 0.6, opacity: 0 }}
        animate={active ? { scale: 1, opacity: 1 } : { scale: 0.6, opacity: 0 }}
        transition={{ type: "spring", stiffness: 300, damping: 20 }}
      >
        {collection ? <CollectionIcon className="size-10 text-muted-foreground" strokeWidth={1.6} /> : empty && !filter ? (
          <span className="relative flex size-10 items-center justify-center">
            <span className="absolute inset-0 animate-ping rounded-full bg-up/30" />
            <span className="size-3 rounded-full bg-up" />
          </span>
        ) : (
          <CircleCheck className="size-10 text-muted-foreground" strokeWidth={1.6} />
        )}
      </motion.div>
      <h1 className="font-heading text-[26px] font-semibold dark:font-bold">{title}</h1>
      {body && <p className="text-[15px] leading-normal text-muted-foreground">{body}</p>}
      {(collection || filter || !empty) && (
        <Button variant="outline" className="mt-2 h-12 rounded-full px-6 text-[15px]" onClick={onAction}>
          {filter || collection ? "Back to feed" : "Replay stories"}
        </Button>
      )}
    </div>
  );
}
