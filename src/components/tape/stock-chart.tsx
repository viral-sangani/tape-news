import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAction } from "convex/react";
import { useTheme } from "next-themes";
import { AnimatePresence, motion } from "motion/react";
import { Maximize2, Smartphone, X } from "lucide-react";
import {
  AreaSeries,
  ColorType,
  CrosshairMode,
  LineType,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import { api } from "@convex/_generated/api";
import { fmtPct, fmtPrice, toneClass } from "@/lib/format";
import { Skeleton } from "@/components/ui/skeleton";
import { Segmented } from "./period-toggle";
import { CHART_RANGES, type ChartRange } from "./types";

type Point = { t: number; v: number };
const INTRADAY: ChartRange[] = ["24H", "3D", "7D", "1M"];

// Shared across mounts so switching back to a range or reopening a stock is instant.
const cache = new Map<string, { at: number; points: Point[] }>();
const pending = new Map<string, Promise<Point[]>>();
const TTL_MS = 60_000;

export function loadChart(
  fetchChart: (args: { symbol: string; range: ChartRange }) => Promise<Point[]>,
  symbol: string,
  range: ChartRange,
) {
  const key = `${symbol}:${range}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return Promise.resolve(hit.points);
  const request = pending.get(key);
  if (request) return request;
  const next = fetchChart({ symbol, range })
    .then((points) => {
      cache.set(key, { at: Date.now(), points });
      return points;
    })
    .finally(() => pending.delete(key));
  pending.set(key, next);
  return next;
}

function cssVar(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** Turns "#3dd68c" into "rgba(61, 214, 140, a)". Canvas does not support color-mix. */
function withAlpha(hex: string, a: number) {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** Yahoo timestamps are UTC and lightweight-charts draws UTC, so shift them to local time. */
const toLocal = (t: number) => (t - new Date(t * 1000).getTimezoneOffset() * 60) as UTCTimestamp;

export function ChartCanvas({
  points,
  range,
  className,
  interactive = true,
}: {
  points: Point[] | undefined;
  range: ChartRange;
  className?: string;
  /** false: display only, for story covers. No zoom or pan, and swipes pass through. */
  interactive?: boolean;
}) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Area"> | null>(null);
  const { resolvedTheme } = useTheme();

  // Create once.
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const c = createChart(node, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        fontFamily: getComputedStyle(document.body).fontFamily,
        fontSize: 11,
        attributionLogo: true,
      },
      grid: { vertLines: { visible: false } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.12, bottom: 0.08 } },
      timeScale: { borderVisible: false, rightOffset: 2, fixLeftEdge: true, fixRightEdge: true },
      crosshair: { mode: interactive ? CrosshairMode.Magnet : CrosshairMode.Hidden },
      handleScroll: interactive
        ? { vertTouchDrag: false, horzTouchDrag: true, mouseWheel: true, pressedMouseMove: true }
        : false,
      handleScale: interactive ? { pinch: true, mouseWheel: true, axisPressedMouseMove: { time: true, price: true } } : false,
      localization: { priceFormatter: (p: number) => fmtPrice(p) },
    });
    series.current = c.addSeries(AreaSeries, {
      lineWidth: 2,
      lineType: LineType.Simple,
      priceLineVisible: true,
      lastValueVisible: true,
    });
    chart.current = c;
    // Stop chart drags from also moving the horizontal panes.
    const stop = (e: Event) => e.stopPropagation();
    if (interactive) node.addEventListener("pointerdown", stop);
    return () => {
      node.removeEventListener("pointerdown", stop);
      c.remove();
      chart.current = null;
      series.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- created once; `interactive` never changes per instance
  }, []);

  // Theme colours.
  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    const id = requestAnimationFrame(() => {
      c.applyOptions({
        layout: { textColor: cssVar("--muted-foreground") },
        grid: { horzLines: { color: cssVar("--border") } },
        crosshair: {
          vertLine: { color: cssVar("--ring"), labelBackgroundColor: cssVar("--accent") },
          horzLine: { color: cssVar("--ring"), labelBackgroundColor: cssVar("--accent") },
        },
      });
    });
    return () => cancelAnimationFrame(id);
  }, [resolvedTheme]);

  // Data.
  useEffect(() => {
    const c = chart.current;
    const s = series.current;
    if (!c || !s || !points?.length) return;
    const up = points[points.length - 1].v >= points[0].v;
    const color = cssVar(up ? "--up" : "--down");
    s.applyOptions({
      lineColor: color,
      topColor: withAlpha(color, 0.22),
      bottomColor: withAlpha(color, 0),
    });
    const seen = new Set<number>();
    s.setData(
      points
        .map((p) => ({ time: toLocal(p.t), value: p.v }))
        .filter((p) => (seen.has(p.time) ? false : (seen.add(p.time), true))),
    );
    c.applyOptions({ timeScale: { timeVisible: INTRADAY.includes(range), secondsVisible: false } });
    c.timeScale().fitContent();
  }, [points, range, resolvedTheme]);

  return (
    <div
      ref={el}
      className={className}
      style={{ touchAction: interactive ? "pan-y" : "auto", pointerEvents: interactive ? undefined : "none" }}
    />
  );
}

export function useChartData(symbol: string, range: ChartRange, enabled = true) {
  const fetchChart = useAction(api.market.chart);
  const key = `${symbol}:${range}`;
  const [state, setState] = useState<{ key: string; points?: Point[]; error?: boolean }>({ key });

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    loadChart(fetchChart, symbol, range)
      .then((points) => !cancelled && setState({ key, points }))
      .catch(() => !cancelled && setState({ key, error: true }));
    return () => {
      cancelled = true;
    };
  }, [key, symbol, range, fetchChart, enabled]);

  return state.key === key ? state : { key };
}

function RangeChange({ points, range }: { points?: Point[]; range: ChartRange }) {
  if (!points?.length) return <span className="text-sm text-muted-foreground">{range}</span>;
  const change = (points[points.length - 1].v / points[0].v - 1) * 100;
  return (
    <span className={`tabular text-sm font-semibold ${toneClass(change)}`}>
      {fmtPct(change)} <span className="font-normal text-muted-foreground">{range === "All" ? "all time" : range}</span>
    </span>
  );
}

async function enterLandscape() {
  try {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    }
    const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    await o.lock?.("landscape");
    return true;
  } catch {
    return false; // iOS Safari has no element fullscreen or orientation lock
  }
}

async function leaveLandscape() {
  try {
    screen.orientation?.unlock?.();
  } catch {}
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
}

/** Price chart with range buttons, pinch, drag and wheel zoom, a right-side price scale, and full screen. */
export function StockChart({ symbol, price }: { symbol: string; price: number | null }) {
  const [range, setRange] = useState<ChartRange>("1M");
  const [full, setFull] = useState(false);
  const [hint, setHint] = useState(false);
  const data = useChartData(symbol, range);

  const open = useCallback(async () => {
    setFull(true);
    const locked = await enterLandscape();
    if (!locked && window.matchMedia("(orientation: portrait)").matches) {
      setHint(true);
      setTimeout(() => setHint(false), 2600);
    }
  }, []);
  const close = useCallback(() => {
    setFull(false);
    void leaveLandscape();
  }, []);

  useEffect(() => {
    if (!full) return;
    const onFs = () => !document.fullscreenElement && setFull(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("fullscreenchange", onFs);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      window.removeEventListener("keydown", onKey);
    };
  }, [full, close]);

  const chartBody = (className: string) =>
    data.points ? (
      <ChartCanvas points={data.points} range={range} className={className} />
    ) : data.error ? (
      <div className={`${className} flex items-center justify-center text-sm text-muted-foreground`}>Chart unavailable</div>
    ) : (
      <Skeleton className={className} />
    );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <RangeChange points={data.points} range={range} />
        <motion.button
          type="button"
          aria-label="Full screen chart"
          onClick={open}
          whileTap={{ scale: 0.9 }}
          className="-mr-2 flex size-10 items-center justify-center rounded-full text-muted-foreground"
        >
          <Maximize2 className="size-[18px]" strokeWidth={2} />
        </motion.button>
      </div>
      {chartBody("h-[260px] w-full")}
      <Segmented options={CHART_RANGES} value={range} onChange={setRange} label="Chart range" compact />

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {full && (
              <motion.div
                key="fs"
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.98 }}
                transition={{ duration: 0.2 }}
                className="fixed inset-0 z-[100] flex flex-col gap-2 bg-background px-[max(env(safe-area-inset-left),12px)] pt-[max(env(safe-area-inset-top),8px)] pr-[max(env(safe-area-inset-right),12px)] pb-[max(env(safe-area-inset-bottom),8px)]"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-baseline gap-3">
                    <span className="text-[15px] font-semibold tracking-wide">{symbol}</span>
                    <span className="tabular font-heading text-xl font-semibold">{fmtPrice(price)}</span>
                    <RangeChange points={data.points} range={range} />
                  </div>
                  <motion.button
                    type="button"
                    aria-label="Close full screen chart"
                    onClick={close}
                    whileTap={{ scale: 0.9 }}
                    className="flex size-11 items-center justify-center rounded-full bg-muted"
                  >
                    <X className="size-5" strokeWidth={2} />
                  </motion.button>
                </div>
                <div className="min-h-0 grow">{chartBody("h-full w-full")}</div>
                <Segmented
                  options={CHART_RANGES}
                  value={range}
                  onChange={setRange}
                  label="Chart range"
                  compact
                  className="mx-auto max-w-xl"
                />
                <AnimatePresence>
                  {hint && (
                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      className="pointer-events-none absolute inset-x-0 top-1/2 mx-auto flex w-fit -translate-y-1/2 items-center gap-2 rounded-full bg-foreground px-4 py-2 text-sm text-background"
                    >
                      <motion.span animate={{ rotate: [0, -90, -90, 0] }} transition={{ duration: 1.6, repeat: 1 }}>
                        <Smartphone className="size-4" />
                      </motion.span>
                      Turn your phone sideways
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </div>
  );
}
