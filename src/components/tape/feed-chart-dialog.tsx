import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { animate, motion, useMotionValue, useReducedMotion, type PanInfo } from "motion/react";
import { X } from "lucide-react";
import { fmtPrice } from "@/lib/format";
import { Skeleton } from "@/components/ui/skeleton";
import { ChartCanvas, useChartData } from "./stock-chart";
import { Segmented } from "./period-toggle";
import { CHART_RANGES, type ChartRange } from "./types";

const spring = { type: "spring", stiffness: 380, damping: 36 } as const;

export function FeedChartDialog({ symbol, price, onClose }: { symbol: string; price: number | null; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closing = useRef(false);
  const reduced = useReducedMotion();
  const y = useMotionValue(0);
  const [range, setRange] = useState<ChartRange>("1M");
  const data = useChartData(symbol, range);

  useLayoutEffect(() => {
    const panel = dialog.current;
    panel?.showModal();
    y.set(reduced ? 0 : Math.min(window.innerHeight * 0.18, 140));
    const animation = animate(y, 0, spring);
    return () => {
      animation.stop();
      panel?.close();
    };
  }, [reduced, y]);

  const dismiss = () => {
    if (closing.current) return;
    closing.current = true;
    if (reduced) onClose();
    else void animate(y, window.innerHeight, { duration: 0.22, ease: [0.32, 0.72, 0, 1] }).then(onClose);
  };

  const drag = (_: PointerEvent, info: PanInfo) => {
    if (!closing.current && !reduced) y.set(Math.max(0, info.offset.y));
  };

  const end = (event: PointerEvent, info: PanInfo) => {
    if (closing.current) return;
    if (event.type !== "pointercancel" && (info.offset.y > 100 || (info.offset.y > 24 && info.velocity.y > 600))) dismiss();
    else void animate(y, 0, spring);
  };

  return createPortal(
    <dialog
      ref={dialog}
      aria-label={`${symbol} full screen chart`}
      onCancel={(event) => { event.preventDefault(); dismiss(); }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden border-0 bg-transparent p-0 text-foreground backdrop:bg-black/55"
    >
      <motion.div style={{ y }} className="flex h-full flex-col gap-3 bg-background px-3 pb-[max(env(safe-area-inset-bottom),12px)]">
        <motion.div
          onPanStart={() => y.stop()}
          onPan={drag}
          onPanEnd={end}
          style={{ touchAction: "none" }}
          className="relative flex shrink-0 items-center justify-between gap-3 pt-[calc(max(env(safe-area-inset-top),8px)+16px)]"
        >
          <span aria-hidden className="absolute inset-x-0 top-[max(env(safe-area-inset-top),12px)] mx-auto h-1 w-10 rounded-full bg-muted-foreground/45" />
          <div className="flex items-baseline gap-3">
            <span className="text-sm font-semibold tracking-wide">{symbol}</span>
            {price != null && <span className="tabular font-heading text-xl font-semibold">{fmtPrice(price)}</span>}
          </div>
          <button type="button" aria-label="Close full screen chart" onClick={dismiss} className="flex size-11 items-center justify-center rounded-full bg-muted">
            <X className="size-5" />
          </button>
        </motion.div>
        <div className="min-h-0 grow">
          {data.points?.length ? <ChartCanvas points={data.points} range={range} className="h-full w-full" />
            : data.error || data.points ? <div className="flex h-full items-center justify-center text-sm text-muted-foreground">Chart unavailable</div>
            : <Skeleton className="h-full w-full" />}
        </div>
        <Segmented options={CHART_RANGES} value={range} onChange={setRange} label="Chart range" compact className="mx-auto max-w-xl" />
      </motion.div>
    </dialog>,
    document.body,
  );
}
