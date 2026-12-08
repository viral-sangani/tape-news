import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, ChevronDown, ChevronRight } from "lucide-react";
import { api } from "@convex/_generated/api";
import { Skeleton } from "@/components/ui/skeleton";
import { fmtArrowPct, fmtPct, fmtPrice, toneClass } from "@/lib/format";
import { Sparkline } from "./charts";
import { Logo } from "./logo";
import { Segmented } from "./period-toggle";
import { PERIODS, type DipGroup, type Period } from "./types";

type Row = DipGroup & { shown: { change: number | null; price: number | null } };

/** The row shows the company's most-dipped token for the chosen period. */
function summarise(g: DipGroup, period: Period): Row["shown"] {
  const worst = [...g.variants].sort(
    (a, b) => (a.change24h ?? Number.POSITIVE_INFINITY) - (b.change24h ?? Number.POSITIVE_INFINITY),
  )[0];
  if (period === "24H") return { change: worst?.change24h ?? g.change["24H"], price: worst?.price ?? g.stockPrice };
  return { change: g.change[period], price: worst?.price ?? g.stockPrice };
}

export function DipsPane({ onPick, onClose, menu }: { onPick: (symbol: string) => void; onClose: () => void; menu: React.ReactNode }) {
  const groups = useQuery(api.app.dips, {});
  const [period, setPeriod] = useState<Period>("3D");
  const [open, setOpen] = useState<string | null>(null);

  const rows = useMemo(() => {
    if (!groups) return undefined;
    const v = (r: Row) => r.shown.change ?? Number.POSITIVE_INFINITY;
    return groups.map((g) => ({ ...g, shown: summarise(g, period) })).sort((a, b) => v(a) - v(b));
  }, [groups, period]);

  return (
    <div className="flex h-full flex-col pt-[env(safe-area-inset-top)]">
      <div className="flex items-center justify-between pt-3.5 pr-2 pl-2.5">
        <div className="flex items-center gap-1.5">
          <div className="flex size-11 shrink-0">{menu}</div>
          <h1 className="font-heading text-[30px] font-semibold tracking-[-0.02em] dark:font-bold">Dips</h1>
        </div>
        <motion.button
          type="button"
          onClick={onClose}
          whileTap={{ scale: 0.94 }}
          className="flex h-11 items-center gap-1 px-3 text-sm font-semibold"
        >
          Feed
          <ChevronRight className="size-[18px]" strokeWidth={2} />
        </motion.button>
      </div>
      <p className="px-5 text-[13px] text-muted-foreground">Stocks you can hold on Solana · biggest drop first</p>

      <div className="px-5 pt-4">
        <Segmented options={PERIODS} value={period} onChange={setPeriod} label="Period" />
      </div>

      <div className="mt-3.5 flex h-7 shrink-0 items-center gap-3 border-b px-5 text-[11px] tracking-[0.06em] text-muted-foreground uppercase">
        <span className="grow">Stock</span>
        <span className="w-16 text-center">7D</span>
        <span className="w-[92px] text-right">{period} · price</span>
      </div>

      <div className="no-scrollbar min-h-0 grow overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">
        {rows === undefined ? (
          Array.from({ length: 9 }, (_, i) => (
            <div key={i} className="flex h-16 items-center gap-3 border-b px-5">
              <Skeleton className="size-9 rounded-full" />
              <div className="flex grow flex-col gap-1.5">
                <Skeleton className="h-4 w-16" />
                <Skeleton className="h-3 w-28" />
              </div>
              <Skeleton className="h-5 w-16" />
              <Skeleton className="h-8 w-[92px]" />
            </div>
          ))
        ) : (
          <ul>
            {rows.map((r, i) => {
              const expanded = open === r.symbol;
              return (
                <motion.li
                  key={r.symbol}
                  layout="position"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    layout: { type: "spring", stiffness: 420, damping: 38 },
                    default: { delay: Math.min(i, 12) * 0.025 },
                  }}
                  className="border-b"
                >
                  <motion.button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => setOpen(expanded ? null : r.symbol)}
                    whileTap={{ backgroundColor: "var(--muted)" }}
                    className="flex min-h-16 w-full items-center gap-3 px-5 text-left"
                  >
                    <Logo src={r.logo} symbol={r.symbol} />
                    <span className="flex min-w-0 grow flex-col gap-0.5">
                      <span className="flex items-center gap-1 text-[15px] font-semibold">
                        {r.symbol}
                        <motion.span animate={{ rotate: expanded ? 180 : 0 }} className="text-muted-foreground">
                          <ChevronDown className="size-3.5" strokeWidth={2.4} />
                        </motion.span>
                      </span>
                      <span className="truncate text-[12.5px] text-muted-foreground">{r.name}</span>
                    </span>
                    <Sparkline values={r.spark} />
                    <span className="flex w-[92px] flex-col items-end gap-0.5">
                      <AnimatePresence mode="popLayout" initial={false}>
                        <motion.span
                          key={period}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.18 }}
                          className={`tabular text-[15px] font-semibold ${toneClass(r.shown.change)}`}
                        >
                          {fmtPct(r.shown.change)}
                        </motion.span>
                      </AnimatePresence>
                      <span className="tabular text-[12.5px] text-muted-foreground">{fmtPrice(r.shown.price)}</span>
                    </span>
                  </motion.button>

                  <AnimatePresence initial={false}>
                    {expanded && (
                      <motion.div
                        key="variants"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ type: "spring", stiffness: 380, damping: 36 }}
                        className="overflow-hidden"
                      >
                        <div className="mx-5 mb-3 rounded-xl bg-muted px-4">
                          {r.variants.map((v) => (
                            <div key={v.mint} className="flex items-center justify-between border-b py-2.5 last:border-b-0">
                              <span className="flex flex-col gap-0.5">
                                <span className="text-sm font-semibold">{v.token}</span>
                                <span className="text-xs text-muted-foreground">{v.issuer}</span>
                              </span>
                              <span className="flex flex-col items-end gap-0.5">
                                <span className="tabular text-sm">{fmtPrice(v.price)}</span>
                                <span className={`tabular text-xs font-semibold ${toneClass(v.change24h)}`}>
                                  {fmtArrowPct(v.change24h)} 24H
                                </span>
                              </span>
                            </div>
                          ))}
                        </div>
                        <motion.button
                          type="button"
                          onClick={() => onPick(r.symbol)}
                          whileTap={{ scale: 0.98 }}
                          className="mx-5 mb-3 flex h-11 w-[calc(100%-40px)] items-center justify-center gap-1.5 rounded-xl border border-input text-sm font-semibold"
                        >
                          {r.symbol} news
                          <ArrowRight className="size-4" strokeWidth={2} />
                        </motion.button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
