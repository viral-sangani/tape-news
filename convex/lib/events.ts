import type { Doc } from "../_generated/dataModel";
import { pct } from "./returns";
import { adjustForSplits, priceOnCloseBasis } from "./splits";

export const HOUR = 3_600_000;
export const EVENT_LOOKBACK = 48 * HOUR;
export const COVERAGE_LIMIT = 20;
type Source = NonNullable<Doc<"stories">["coverage"]>[number];

export function articleUrl(value: string | undefined) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return undefined;
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
    }
    return url.href;
  } catch {
    return undefined;
  }
}

export function legacyCoverage(story: Doc<"stories">): NonNullable<Doc<"stories">["coverage"]> {
  return [{
    site: story.publisher ?? "Publisher",
    headline: story.headline,
    link: articleUrl(story.link),
    level: "Report" as const,
  }];
}

export function articleReceipt(item: Doc<"newsItems">) {
  const provider = item.source === "alpaca" ? "Alpaca"
    : item.source === "yahoo" ? "Yahoo Finance"
    : item.source === "sec-8k" || item.source === "sec-form4" ? "SEC EDGAR"
    : "Tape";
  return { provider, receivedAt: item.receivedAt ?? item._creationTime };
}

export function sameSource(a: Source, b: Pick<Source, "link" | "site" | "headline">) {
  return Boolean(a.link && a.link === b.link)
    || (a.site.toLowerCase() === b.site.toLowerCase() && a.headline === b.headline);
}

export function mergeCoverage(sources: Source[], incoming: Source) {
  const index = sources.findIndex((source) => sameSource(source, incoming));
  if (index < 0) return [...sources, incoming].sort((a, b) => publicOrder(a) - publicOrder(b)).slice(0, COVERAGE_LIMIT);
  const existing = sources[index];
  const receipts = new Map((existing.receipts ?? []).map((receipt) => [receipt.provider, receipt]));
  for (const receipt of incoming.receipts ?? []) {
    const prior = receipts.get(receipt.provider);
    if (!prior || receipt.receivedAt < prior.receivedAt) receipts.set(receipt.provider, receipt);
  }
  const publishedAt = existing.publishedAt === undefined ? incoming.publishedAt
    : Math.min(existing.publishedAt, incoming.publishedAt ?? existing.publishedAt);
  return sources.map((source, i) => i === index ? {
    ...existing, publishedAt, acceptedAt: existing.acceptedAt ?? incoming.acceptedAt,
    receipts: [...receipts.values()].sort((a, b) => a.receivedAt - b.receivedAt),
  } : source);
}

export function publicOrder(source: Source) {
  return source.publishedAt ?? source.receipts?.[0]?.receivedAt ?? Number.POSITIVE_INFINITY;
}

/** The story's reference price on the same share basis as the asset's latest price, across any split between them. */
export function referenceOnPriceBasis(story: Doc<"stories">, asset: Doc<"assets"> | null) {
  const reference = story.referencePrice;
  if (reference === undefined || !asset?.splits?.length || !asset.price || asset.priceAsOf === undefined) return reference;
  const then = adjustForSplits(reference, story.publishedAt, asset.splits, (split) => split.closeBefore);
  return then * asset.price / priceOnCloseBasis(asset, asset.priceAsOf)!;
}

export function storyMove(story: Doc<"stories">, asset: Doc<"assets"> | null) {
  if (!asset?.priceAsOf || asset.priceAsOf <= story.publishedAt) return undefined;
  const overnight = asset.overnightQuoteStart;
  if (overnight !== undefined && story.publishedAt >= overnight && story.overnightReferenceCheckedFor !== overnight) return undefined;
  return pct(asset.price, referenceOnPriceBasis(story, asset));
}

export function displayedStoryMove(story: Doc<"stories">, asset: Doc<"assets"> | null) {
  const move = storyMove(story, asset);
  if (move !== undefined && Number.isFinite(move)) return { move, moveStatus: "quoted" as const };
  const asOf = asset?.priceAsOf;
  if (!asset?.price || !asOf || !story.referencePrice) return { move: null, moveStatus: "unavailable" as const };
  if (asOf <= story.publishedAt && asset.overnightQuoteStart === undefined && ["CLOSED", "PREPRE", "POSTPOST"].includes(asset.marketState ?? "")) {
    return { move: null, moveStatus: "market-closed" as const };
  }
  return { move: null, moveStatus: "awaiting-quote" as const };
}
