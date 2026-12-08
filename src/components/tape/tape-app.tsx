"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { animate, motion, useMotionValue, type PanInfo } from "motion/react";
import { DipsPane } from "./dips-pane";
import { FeedPane } from "./feed-pane";
import { useUrgentAlerts } from "./urgent-alerts";
import { DetailPane } from "./detail-pane";
import { MenuDrawer } from "./menu-drawer";
import { readBookmarks, toggleBookmark, type StoryCollection } from "./story-library";
import { readStoryLikes, saveStoryLike } from "./story-feedback";
import type { Story } from "./types";

// Panes sit side by side: Dips ← Feed → Detail.
const DIPS = 0;
const FEED = 1;
const DETAIL = 2;
const SPRING = { type: "spring", stiffness: 380, damping: 40, mass: 0.9 } as const;

function useWidth(ref: React.RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, [ref]);
  return width;
}

export function TapeApp({ initialStory }: { initialStory: string | null }) {
  const [pane, setPane] = useState(FEED);
  const [filter, setFilter] = useState<string | null>(null);
  const [collection, setCollection] = useState<StoryCollection | null>(null);
  const [bookmarks, setBookmarks] = useState(readBookmarks);
  const [likes, setLikes] = useState(readStoryLikes);
  const [active, setActive] = useState<Story | null>(null);
  const [detailSymbol, setDetailSymbol] = useState<string | null>(null);
  const [detailStoryId, setDetailStoryId] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ id: string } | null>(() => initialStory ? { id: initialStory } : null);
  const alerts = useUrgentAlerts();
  const openStory = useCallback((id: string) => {
    setFocus({ id });
    setFilter(null);
    setCollection(null);
    setPane(FEED);
  }, []);
  useEffect(() => {
    const handle = (event: MessageEvent) => {
      if (event.data?.type === "open-story" && typeof event.data.id === "string") openStory(event.data.id);
    };
    navigator.serviceWorker?.addEventListener("message", handle);
    return () => navigator.serviceWorker?.removeEventListener("message", handle);
  }, [openStory]);

  const frame = useRef<HTMLDivElement>(null);
  const width = useWidth(frame);
  const x = useMotionValue(0);
  const paneRef = useRef(pane);
  useLayoutEffect(() => {
    paneRef.current = pane;
  }, [pane]);

  const maxPane = active ? DETAIL : FEED;

  // Jump into place on first measure and on resize. Animate when the pane changes.
  useLayoutEffect(() => {
    if (width) x.jump(-paneRef.current * width);
  }, [width, x]);
  useEffect(() => {
    if (!width) return;
    const controls = animate(x, -pane * width, SPRING);
    return () => controls.stop();
  }, [pane, width, x]);

  const go = useCallback(
    (next: number) => {
      const target = Math.max(DIPS, Math.min(maxPane, next));
      if (target === DETAIL && active) {
        setDetailSymbol(active.symbol);
        setDetailStoryId(active.id);
      }
      if (target !== paneRef.current && typeof navigator !== "undefined") navigator.vibrate?.(6);
      setPane(target);
      if (target === paneRef.current) animate(x, -target * width, SPRING);
    },
    [maxPane, active, width, x],
  );

  const onDragEnd = (_: unknown, info: PanInfo) => {
    const threshold = width * 0.2;
    let next = pane;
    if (info.offset.x < -threshold || info.velocity.x < -450) next = pane + 1;
    else if (info.offset.x > threshold || info.velocity.x > 450) next = pane - 1;
    go(next);
  };

  // Left and right arrow keys on desktop.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest("dialog[open]")) return;
      if (e.key === "ArrowLeft") go(paneRef.current - 1);
      if (e.key === "ArrowRight") go(paneRef.current + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  const onActive = useCallback((s: Story | null) => setActive(s), []);

  return (
    <main className="flex h-dvh w-full justify-center bg-background">
      <div ref={frame} className="relative h-full w-full max-w-[480px] overflow-hidden bg-background sm:border-x">
        <motion.div
          className="flex h-full"
          style={{ x, width: width ? width * 3 : "300%", opacity: width ? 1 : 0 }}
          drag="x"
          dragDirectionLock
          dragConstraints={{ left: -maxPane * width, right: 0 }}
          dragElastic={0.08}
          dragMomentum={false}
          onDragEnd={onDragEnd}
        >
          <section aria-label="Dips" inert={pane !== DIPS} className="h-full shrink-0" style={{ width: width || "33.333%" }}>
            <DipsPane
              menu={pane === DIPS && <MenuDrawer alerts={alerts} onOpenCollection={(value) => {
                setFocus(null);
                setFilter(null);
                setCollection(value);
                go(FEED);
              }} />}
              onPick={(symbol) => {
                setFocus(null);
                setFilter(symbol);
                setCollection(null);
                go(FEED);
              }}
              onClose={() => go(FEED)}
            />
          </section>
          <section aria-label="Stories" inert={pane !== FEED} className="h-full shrink-0" style={{ width: width || "33.333%" }}>
            <FeedPane
              key={collection ?? filter ?? "all"}
              filter={filter}
              focus={focus}
              visible={pane === FEED}
              collection={collection}
              bookmarks={bookmarks}
              likes={likes}
              onLike={(story, liked) => setLikes(saveStoryLike(story, liked, story.savedIds))}
              onToggleBookmark={(story) => setBookmarks(toggleBookmark(story.id, story.savedIds))}
              onClearFilter={() => {
                setFilter(null);
                setCollection(null);
              }}
              onActive={onActive}
              onOpenDetail={() => go(DETAIL)}
            />
          </section>
          <section aria-label="Stock detail" inert={pane !== DETAIL} className="h-full shrink-0" style={{ width: width || "33.333%" }}>
            <DetailPane
              symbol={detailSymbol}
              storyId={detailStoryId}
              visible={pane === DETAIL}
              onBack={() => go(FEED)}
              onCompanyNews={(symbol) => {
                setFocus(null);
                setFilter(symbol);
                setCollection(null);
                go(FEED);
              }}
            />
          </section>
        </motion.div>
      </div>
    </main>
  );
}
