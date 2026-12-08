import { useEffect } from "react";
import { useAction, useConvex } from "convex/react";
import { api } from "@convex/_generated/api";
import { loadChart } from "./stock-chart";
import type { Story } from "./types";

const covers = new Map<string, HTMLImageElement>();

function canPrefetch() {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return !connection?.saveData && !connection?.effectiveType?.endsWith("2g");
}

export function useFeedPrefetch(visible: boolean, active?: Story, next?: Story, second?: Story, third?: Story) {
  const convex = useConvex();
  const chart = useAction(api.market.chart);
  const symbol = active?.symbol;
  const storyId = active?.id;
  const nextImage = next?.imageUrl;
  const secondImage = second?.imageUrl;
  const thirdImage = third?.imageUrl;
  const nextChart = !nextImage ? next?.symbol : undefined;
  const secondChart = !secondImage ? second?.symbol : undefined;

  useEffect(() => {
    if (!visible || !canPrefetch()) return;
    for (const url of [nextImage, secondImage, thirdImage]) {
      if (!url || covers.has(url)) continue;
      if (covers.size >= 6) {
        const oldest = covers.keys().next().value;
        if (oldest) covers.delete(oldest);
      }
      const image = new Image();
      image.referrerPolicy = "no-referrer";
      image.fetchPriority = "low";
      image.decoding = "async";
      image.onerror = () => covers.delete(url);
      image.src = url;
      covers.set(url, image);
    }
    const timer = window.setTimeout(() => {
      for (const ticker of new Set([nextChart, secondChart])) {
        if (ticker) void loadChart(chart, ticker, "1M").catch(() => {});
      }
      if (symbol && storyId) {
        convex.prewarmQuery({ query: api.app.detail, args: { symbol, storyId }, extendSubscriptionFor: 15_000 });
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [visible, chart, convex, symbol, storyId, nextImage, secondImage, thirdImage, nextChart, secondChart]);
}
