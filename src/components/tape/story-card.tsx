import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import Image from "next/image";
import { AnimatePresence, motion, type Variants } from "motion/react";
import { Bookmark, Heart, Maximize2, X } from "lucide-react";
import { fmtPrice, fmtStoryMove, toneClass } from "@/lib/format";
import { ChartCanvas, useChartData } from "./stock-chart";
import { Logo } from "./logo";
import { StoryTime } from "./story-time";
import { ShareStoryButton } from "./share-story-button";
import { FeedChartDialog } from "./feed-chart-dialog";
import { SENTIMENT_LABELS } from "@convex/lib/newsClassification";
import type { StoryCollection } from "./story-library";
import type { Story } from "./types";

const text: Variants = {
  out: { opacity: 0, y: 14 },
  in: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: { delay: 0.08 + i * 0.07, type: "spring", stiffness: 260, damping: 30 },
  }),
};

type Props = {
  story: Story;
  active: boolean;
  /** Active or adjacent: allowed to load its chart. */
  near: boolean;
  now: number;
  filter: string | null;
  collection: StoryCollection | null;
  bookmarked: boolean;
  liked: boolean;
  onLike: (liked: boolean) => void;
  onToggleBookmark: () => void;
  onOpenDetail: () => void;
  onClearFilter: () => void;
};

export function TopBar({
  filter,
  collection,
  onClearFilter,
}: Pick<Props, "filter" | "collection" | "onClearFilter">) {
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center gap-2.5 px-4 pt-[max(env(safe-area-inset-top),12px)]">
      <Image src="/icon-192.png?v=2" alt="Tape" width={40} height={40} unoptimized className="shrink-0 rounded-[10px]" />
      <AnimatePresence mode="popLayout" initial={false}>
        {(filter || collection) && (
          <motion.button
            key="chip"
            type="button"
            onClick={onClearFilter}
            aria-label="Clear filter: show all stories"
            initial={{ opacity: 0, scale: 0.85 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.85 }}
            whileTap={{ scale: 0.94 }}
            className="pointer-events-auto flex h-11 items-center gap-2 rounded-full border border-input bg-background pr-2.5 pl-3.5 text-sm font-semibold"
          >
            {collection === "liked" ? "Liked posts" : collection === "bookmarked" ? "Bookmarked posts" : `${filter} news`}
            <X className="size-4" strokeWidth={2.2} />
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}

export function StoryCard({
  story, active, near, now, filter, collection, bookmarked, liked, onLike, onToggleBookmark,
  onOpenDetail, onClearFilter,
}: Props) {
  const q = story.quote;
  const [showChart, setShowChart] = useState(false);
  const [heart, setHeart] = useState<number | null>(null);
  const down = useRef<{ x: number; y: number; id: number } | null>(null);
  const lastTap = useRef<{ x: number; y: number; time: number } | null>(null);
  const onPointerDown = (event: ReactPointerEvent) => {
    const interactive = event.target instanceof Element && event.target.closest("button, a, input, dialog");
    if (!active || !event.isPrimary || event.button !== 0 || interactive) {
      down.current = null;
      lastTap.current = null;
      return;
    }
    down.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
  };
  const onPointerUp = (event: ReactPointerEvent) => {
    const start = down.current;
    down.current = null;
    if (!start || start.id !== event.pointerId || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 12) {
      lastTap.current = null;
      return;
    }
    const previous = lastTap.current;
    if (previous && event.timeStamp - previous.time <= 330
      && Math.hypot(event.clientX - previous.x, event.clientY - previous.y) <= 32) {
      lastTap.current = null;
      if (!liked) onLike(true);
      setHeart(event.timeStamp);
    } else {
      lastTap.current = { x: event.clientX, y: event.clientY, time: event.timeStamp };
    }
  };
  return (
    <article className="relative flex h-full flex-col overflow-hidden bg-background" onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerCancel={() => { down.current = null; lastTap.current = null; }}>
      {showChart && <FeedChartDialog symbol={story.symbol} price={q?.price ?? null} onClose={() => setShowChart(false)} />}
      {heart !== null && (
        <motion.span key={heart} aria-hidden initial={{ opacity: 0, scale: 0.55 }} animate={{ opacity: [0, 1, 1, 0], scale: [0.55, 1.12, 1, 0.92] }}
          transition={{ duration: 0.55, times: [0, 0.25, 0.6, 1] }} onAnimationComplete={() => setHeart(null)}
          className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center text-down">
          <Heart className="size-20 fill-current drop-shadow-md" />
        </motion.span>
      )}
      {/* Cover shows the story image, or the ticker and a one-month chart when there is none. */}
      <Cover story={story} active={active} near={near} onOpenChart={() => setShowChart(true)}>
        {active && <TopBar filter={filter} collection={collection} onClearFilter={onClearFilter} />}
      </Cover>
      {/* Text never scrolls. It takes its natural height and the cover shrinks to fit. */}
      <motion.div
        className="flex min-h-0 flex-[0_1_auto] flex-col gap-[clamp(8px,1.5dvh,14px)] overflow-hidden px-5 pt-[clamp(12px,2dvh,20px)] pb-2"
        initial="out"
        animate={active ? "in" : "out"}
      >
        <motion.button
          type="button"
          custom={0}
          variants={text}
          whileTap={{ scale: 0.97 }}
          onClick={onOpenDetail}
          aria-label={`Open ${story.symbol} stock details`}
          className="flex h-11 w-full shrink-0 items-center gap-2 rounded-xl border border-input bg-card py-1.5 pr-2.5 pl-1.5 text-left"
        >
          <Logo src={q?.logo} symbol={story.symbol} className="size-7 shrink-0" />
          <span className="shrink-0 text-sm font-semibold tracking-wide">{story.symbol}</span>
          <span className="min-w-0 flex-1 truncate text-sm text-foreground-2">{q?.name}</span>
          {q?.price != null && <span className="tabular shrink-0 text-sm">{fmtPrice(q.price)}</span>}
          <span className="flex shrink-0 flex-col items-end gap-0.5 border-l pl-2 leading-none">
            <span className={`tabular text-[13px] font-semibold ${story.move === 0 ? "text-foreground" : toneClass(story.move)}`}>
              {fmtStoryMove(story.move, story.moveStatus)}
            </span>
            <span className="text-[10px] text-muted-foreground">
              Since news{story.overnightQuote && <span className="sr-only">, delayed overnight quote</span>}
            </span>
          </span>
        </motion.button>

        <motion.span custom={1} variants={text} className="-mb-1 shrink-0 text-[12.5px] text-muted-foreground">
          <StoryTime value={story.publishedAt} now={now} /> · {story.sourceCount} {story.sourceCount === 1 ? "source" : "sources"}
          {story.unconfirmed && " · Unconfirmed"}
          {" · "}
          <span className={story.sentiment === "bullish" ? "text-up" : story.sentiment === "bearish" ? "text-down" : undefined}>
            {SENTIMENT_LABELS[story.sentiment ?? "neutral"]}
          </span>
          {story.priority === "urgent" && <span className="font-medium text-foreground"> · Urgent</span>}
        </motion.span>

        <motion.h1
          custom={2}
          variants={text}
          className="shrink-0 font-heading text-[clamp(21px,3.2dvh,27px)] leading-[1.16] font-semibold tracking-[-0.015em] text-balance dark:font-bold"
        >
          {story.title}
        </motion.h1>

        <motion.p
          custom={3}
          variants={text}
          className="line-clamp-[9] min-h-0 text-[clamp(14px,2dvh,15.5px)] leading-[1.5] text-foreground-2"
        >
          {story.summary}
        </motion.p>
      </motion.div>

      <div className="flex h-[calc(44px+env(safe-area-inset-bottom))] shrink-0 items-start justify-end border-t bg-background px-2 pb-[env(safe-area-inset-bottom)]">
        <div className="flex shrink-0 items-center">
          <motion.button type="button" aria-label={liked ? "Unlike story" : "Like story"} aria-pressed={liked}
            onClick={() => onLike(!liked)} whileTap={{ scale: 0.92 }}
            className={`flex h-11 w-11 items-center justify-center rounded-full ${liked ? "text-down" : ""}`}>
            <Heart className={`size-5 ${liked ? "fill-current" : ""}`} strokeWidth={2} />
          </motion.button>
          <ShareStoryButton storyId={story.id} title={story.title} />
          <motion.button
            type="button"
            aria-label="Bookmark story"
            aria-pressed={bookmarked}
            onClick={onToggleBookmark}
            whileTap={{ scale: 0.92 }}
            className="flex h-11 w-11 items-center justify-center rounded-full"
          >
            <Bookmark className="size-5" fill={bookmarked ? "currentColor" : "none"} strokeWidth={2} />
          </motion.button>
        </div>
      </div>
    </article>
  );
}

function Cover({
  story,
  active,
  near,
  onOpenChart,
  children,
}: {
  story: Story;
  active: boolean;
  near: boolean;
  onOpenChart: () => void;
  children: React.ReactNode;
}) {
  const [load, setLoad] = useState<{ url: string; status: "ok" | "failed" } | null>(null);
  const state = load?.url === story.imageUrl ? load?.status : "loading";
  const showImage = !!story.imageUrl && state !== "failed";
  return (
    <div className="relative max-h-[50%] min-h-[112px] flex-[1_1_0%] overflow-hidden bg-tile">
      {showImage ? (
        <>
          <motion.img
            src={story.imageUrl!}
            alt=""
            referrerPolicy="no-referrer"
            decoding="async"
            loading={active || near ? "eager" : "lazy"}
            fetchPriority={active ? "high" : "low"}
            onLoad={() => setLoad({ url: story.imageUrl!, status: "ok" })}
            onError={() => setLoad({ url: story.imageUrl!, status: "failed" })}
            className="absolute inset-0 size-full object-cover"
            initial={{ opacity: 0, scale: 1.06 }}
            animate={state === "ok" ? { opacity: 1, scale: active ? 1.0 : 1.06 } : { opacity: 0 }}
            transition={{ opacity: { duration: 0.4 }, scale: { duration: 6, ease: "easeOut" } }}
          />
          {/* Keeps the top bar readable on any photo. */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/55 to-transparent" />
          <div className="dark contents text-foreground">{children}</div>
        </>
      ) : (
        <>
          <motion.span
            aria-hidden
            className="pointer-events-none absolute -left-2 bottom-[10%] font-heading text-[clamp(110px,40vw,176px)] leading-none font-bold tracking-[-0.045em] text-tile-text select-none"
            initial={{ opacity: 0, x: -24 }}
            animate={active ? { opacity: 1, x: 0 } : { opacity: 0, x: -24 }}
            transition={{ duration: 0.7, ease: [0.2, 0.8, 0.2, 1] }}
          >
            {story.symbol}
          </motion.span>
          {near && <CoverChart symbol={story.symbol} onOpen={onOpenChart} />}
          {children}
        </>
      )}
    </div>
  );
}

/** The abbreviated cover chart opens into the interactive full-screen chart. */
function CoverChart({ symbol, onOpen }: { symbol: string; onOpen: () => void }) {
  const data = useChartData(symbol, "1M");
  return (
    <motion.button
      type="button"
      aria-label={`Open ${symbol} chart full screen`}
      onTap={onOpen}
      onClick={(event) => { if (event.detail === 0) onOpen(); }}
      className="absolute inset-x-0 top-16 bottom-3"
    >
      {data.points?.length ? <ChartCanvas points={data.points} range="1M" interactive={false} className="size-full" /> : null}
      <Maximize2 aria-hidden className="absolute top-1 right-4 size-4 text-muted-foreground" />
    </motion.button>
  );
}
