// Yahoo split-adjusts its daily closes, and older intraday bars, as soon as it lists a split,
// which can be a day or two before the split takes effect. Live quotes stay on the old share
// basis until the ex-date. Prices are put on one basis before they are compared.

export type Split = {
  /** When the split takes effect. Yahoo dates it at the ex-date open. */
  at: number;
  /** New price divided by old price: 10 for a 1-for-10 reverse split, 0.5 for a 2-for-1 split. */
  factor: number;
  /** Split-adjusted close of the last session before the split. */
  closeBefore?: number;
};

/** Within this time before a split, a price may already be on the new basis or adjusted by Yahoo. */
export const SPLIT_UNCLEAR_MS = 48 * 3_600_000;

const gap = (a: number, b: number) => Math.abs(Math.log(a / b));

/**
 * Puts a price seen at `at` on the basis of the split-adjusted closes. A split due more than two
 * days after `at` always applies. Closer to a split, the price may be on either basis, so the one
 * nearer `anchor`, a split-adjusted price from about the same time, wins.
 */
export function adjustForSplits(
  price: number, at: number, splits: readonly Split[] | undefined, anchor: (split: Split) => number | undefined,
) {
  let adjusted = price;
  for (const split of splits ?? []) {
    if (at >= split.at) continue;
    const near = at >= split.at - SPLIT_UNCLEAR_MS ? anchor(split) : undefined;
    if (!near || gap(adjusted * split.factor, near) < gap(adjusted, near)) adjusted *= split.factor;
  }
  return adjusted;
}

/** The asset's latest price on the basis of its split-adjusted closes. */
export function priceOnCloseBasis(
  asset: { price?: number; priceAsOf?: number; closes: number[]; splits?: Split[] }, fallbackAt: number,
) {
  if (asset.price === undefined) return undefined;
  return adjustForSplits(asset.price, asset.priceAsOf ?? fallbackAt, asset.splits,
    (split) => split.closeBefore ?? asset.closes.at(-1));
}

/** Converts a price Yahoo adjusted for later listed splits back to the price that traded at `at`. */
export function unadjustForSplits(price: number, at: number, splits: readonly Split[] | undefined) {
  // Bars inside the unclear window may or may not be adjusted; story moves sort those out.
  return (splits ?? []).reduce((raw, split) => at < split.at - SPLIT_UNCLEAR_MS ? raw / split.factor : raw, price);
}
