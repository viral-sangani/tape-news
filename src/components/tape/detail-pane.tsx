import { useEffect, useRef, type ReactNode } from "react";
import { useAction, useQuery } from "convex/react";
import { motion } from "motion/react";
import { ArrowUpRight, ChevronLeft } from "lucide-react";
import { api } from "@convex/_generated/api";
import { Skeleton } from "@/components/ui/skeleton";
import { fmtArrowPct, fmtCompact, fmtPct, fmtPrice, fmtStoryMove, toneClass } from "@/lib/format";
import { StockChart } from "./stock-chart";
import { Logo } from "./logo";
import { StoryTime, useNow } from "./story-time";
import { PERIODS, type Detail } from "./types";

type Props = {
  symbol: string | null;
  visible: boolean;
  storyId: string | null;
  onBack: () => void;
  onCompanyNews: (symbol: string) => void;
};

export function DetailPane({ symbol, visible, storyId, onBack, onCompanyNews }: Props) {
  const data = useQuery(api.app.detail, symbol ? { symbol, storyId: storyId ?? undefined } : "skip");
  const ensureStats = useAction(api.market.ensureKeyStats);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (symbol && visible) ensureStats({ symbol }).catch(() => {});
  }, [symbol, visible, ensureStats]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [symbol, storyId]);

  return (
    <div ref={scroller} className="no-scrollbar h-full overflow-y-auto overscroll-contain pb-[calc(28px+env(safe-area-inset-bottom))]">
      <div className="sticky top-0 z-10 flex h-[calc(56px+env(safe-area-inset-top))] items-end justify-between bg-background/90 px-1.5 pt-[env(safe-area-inset-top)] backdrop-blur">
        <motion.button
          type="button"
          aria-label="Back to story"
          onClick={onBack}
          whileTap={{ scale: 0.9 }}
          className="flex size-14 items-center justify-center"
        >
          <ChevronLeft className="size-[22px]" strokeWidth={2} />
        </motion.button>
        <span className="flex h-14 items-center gap-2 text-[15px] font-semibold tracking-wide">
          {symbol && <Logo src={data?.logo} symbol={symbol} className="size-6" />}
          {symbol}
        </span>
        <span className="size-14" />
      </div>
      {data ? <DetailBody d={data} play={visible} onCompanyNews={onCompanyNews} /> : <DetailSkeleton />}
    </div>
  );
}

function Section({ title, children, i }: { title: string; children: ReactNode; i: number }) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ delay: 0.05 * i, type: "spring", stiffness: 240, damping: 30 }}
      className="px-5 pt-7"
    >
      <h2 className="mb-1.5 font-heading text-[21px] font-semibold dark:text-[19px] dark:font-bold">{title}</h2>
      {children}
    </motion.section>
  );
}

function Row({ left, sub, right, rightSub, rightClass }: { left: ReactNode; sub?: ReactNode; right: ReactNode; rightSub?: ReactNode; rightClass?: string }) {
  return (
    <div className="flex items-center justify-between border-b py-3">
      <span className="flex flex-col gap-0.5">
        <span className="text-[15px] font-semibold">{left}</span>
        {sub && <span className="text-[12.5px] text-muted-foreground">{sub}</span>}
      </span>
      <span className="flex flex-col items-end gap-0.5">
        <span className="tabular text-[15px]">{right}</span>
        {rightSub && <span className={`tabular text-[12.5px] font-semibold ${rightClass ?? ""}`}>{rightSub}</span>}
      </span>
    </div>
  );
}

function DetailBody({ d, play, onCompanyNews }: { d: Detail; play: boolean; onCompanyNews: (s: string) => void }) {
  const now = useNow();
  const s = d.stats;
  const stats: [string, string][] = s
    ? [
        ["Market cap", fmtCompact(s.marketCap, "$")],
        ["P/E (TTM)", s.pe ? s.pe.toFixed(1) : "—"],
        ["Volume", fmtCompact(s.volume)],
        ["Avg vol", fmtCompact(s.avgVolume)],
        ["52W low", fmtPrice(s.low52)],
        ["52W high", fmtPrice(s.high52)],
      ]
    : [];
  return (
    <div>
      <div className="flex flex-col gap-1 px-5 pt-1">
        <span className="text-[13px] text-muted-foreground">
          {d.name}
          {d.exchange ? ` · ${d.exchange}` : ""}
        </span>
        <motion.span
          key={d.symbol}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="tabular font-heading text-[46px] leading-[1.1] font-semibold tracking-[-0.02em] dark:font-bold"
        >
          {fmtPrice(d.price)}
        </motion.span>
        <span className={`tabular text-sm font-semibold ${toneClass(d.changes["24H"])}`}>
          {d.change !== null && `${d.change >= 0 ? "▲" : "▼"} $${Math.abs(d.change).toFixed(2)} `}({fmtPct(d.changes["24H"])})
          <span className="ml-2 font-normal text-muted-foreground">Today</span>
        </span>
      </div>

      <div className="px-5 pt-4">
        <StockChart key={d.symbol} symbol={d.symbol} price={d.price} />
      </div>

      <div className="px-5 pt-6">
        <div className="grid grid-cols-4 border-y">
          {PERIODS.map((p, i) => (
            <motion.div
              key={p}
              initial={{ opacity: 0, y: 8 }}
              animate={play ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 }}
              transition={{ delay: 0.15 + i * 0.06 }}
              className={`flex flex-col gap-1.5 py-3.5 ${i ? "border-l pl-3" : ""}`}
            >
              <span className="text-xs text-muted-foreground">{p}</span>
              <span className={`tabular text-base font-semibold ${toneClass(d.changes[p])}`}>{fmtPct(d.changes[p])}</span>
            </motion.div>
          ))}
        </div>
      </div>

      {d.why.length > 0 && (
        <Section title="Why it's moving" i={0}>
          <ul className="flex flex-col gap-3 pt-2">
            {d.why.map((b, i) => (
              <li key={i} className="flex gap-3 text-[15px] leading-normal text-foreground-2">
                <span
                  className={`mt-[9px] size-1.5 shrink-0 rounded-full ${
                    b.tone === "up" ? "bg-up" : b.tone === "down" ? "bg-down" : "bg-muted-foreground"
                  }`}
                />
                <span>{b.text}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Key stats" i={1}>
        {s ? (
          <>
            <div className="grid grid-cols-2 gap-x-5">
              {stats.map(([k, v]) => (
                <div key={k} className="flex justify-between border-b py-3 text-sm">
                  <span className="text-muted-foreground">{k}</span>
                  <span className="tabular">{v}</span>
                </div>
              ))}
            </div>
            {s.earningsDate && (
              <div className="flex justify-between border-b py-3 text-sm">
                <span className="text-muted-foreground">Next earnings</span>
                <span className="tabular"><StoryTime value={s.earningsDate} now={now} /></span>
              </div>
            )}
          </>
        ) : (
          <div className="grid grid-cols-2 gap-x-5 gap-y-3 pt-2">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-5" />
            ))}
          </div>
        )}
      </Section>

      {d.tokens.length > 0 && (
        <Section title="On Solana" i={2}>
          {d.tokens.map((t) => (
            <Row
              key={t.mint}
              left={t.token}
              sub={t.issuer}
              right={fmtPrice(t.price)}
              rightSub={fmtArrowPct(t.change24h)}
              rightClass={toneClass(t.change24h)}
            />
          ))}
        </Section>
      )}

      {d.more.length > 0 && (
        <Section title={`More on ${d.symbol}`} i={3}>
          {d.more.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onCompanyNews(d.symbol)}
              className="flex min-h-11 w-full justify-between gap-4 border-b py-3 text-left"
            >
              <span className="text-[15px] leading-snug">{m.title}</span>
              <span className="shrink-0 text-[12.5px] text-muted-foreground"><StoryTime value={m.publishedAt} now={now} /></span>
            </button>
          ))}
        </Section>
      )}

      {d.coverage.length > 0 && (
        <Section title="Coverage" i={4}>
          {d.storyTiming && (
            <dl className="space-y-2 border-b py-3 text-sm">
              <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
                <dt className="text-muted-foreground">
                  {d.storyTiming.firstPublicKind === "observed" ? "Public by" : d.storyTiming.firstPublicKind === "published" ? "First published" : "Earliest recorded time"}
                </dt>
                <dd className="tabular"><StoryTime now={now} includeClock value={d.storyTiming.firstPublicAt} /></dd>
              </div>
              <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
                <dt className="text-muted-foreground">Stock move since news</dt>
                <dd className={`tabular font-semibold ${d.storyTiming.move === 0 ? "text-foreground" : toneClass(d.storyTiming.move)}`}>
                  {fmtStoryMove(d.storyTiming.move, d.storyTiming.moveStatus)}
                </dd>
              </div>
              {d.storyTiming.referencePrice !== null && (
                <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
                  <dt className="text-muted-foreground">Price before news</dt>
                  <dd className="tabular">{fmtPrice(d.storyTiming.referencePrice)}</dd>
                </div>
              )}
              {d.storyTiming.priceAsOf !== null && (
                <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
                  <dt className="text-muted-foreground">{d.storyTiming.overnightQuote ? "Overnight quote (delayed)" : "Quote as of"}</dt>
                  <dd className="tabular"><StoryTime now={now} includeClock value={d.storyTiming.priceAsOf} /></dd>
                </div>
              )}
            </dl>
          )}
          {d.coverage.map((source, index) => {
            const row = (
              <>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-sm font-medium">{source.site}</span>
                  <span className="text-[12.5px] text-muted-foreground">{source.headline}</span>
                  <span className="mt-1 flex flex-col gap-0.5 text-xs text-muted-foreground">
                    {source.publishedAt !== null && <span>Published <StoryTime now={now} includeClock value={source.publishedAt} /></span>}
                    {source.acceptedAt !== null && <span>SEC accepted <StoryTime now={now} includeClock value={source.acceptedAt} /></span>}
                    {source.receipts.map(({ provider, receivedAt }) => (
                      <span key={provider}>Tape received via {provider} · <StoryTime now={now} includeClock value={receivedAt} /></span>
                    ))}
                    {source.publishedAt === null && source.acceptedAt === null && !source.receipts.length && <span>Timing unavailable</span>}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                  {source.level}
                  {source.link && <ArrowUpRight className="size-4" strokeWidth={2} />}
                </span>
              </>
            );
            const key = source.link ?? `${source.site}:${index}`;
            const className = "flex min-h-11 items-center justify-between gap-3 border-b py-2.5";
            return source.link ? (
              <a key={key} href={source.link} target="_blank" rel="noopener noreferrer" className={className}>{row}</a>
            ) : (
              <div key={key} className={className}>{row}</div>
            );
          })}
        </Section>
      )}
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="flex flex-col gap-3 px-5 pt-2">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-12 w-48" />
      <Skeleton className="h-4 w-32" />
      <Skeleton className="mt-4 h-[150px] w-full" />
      <Skeleton className="mt-4 h-16 w-full" />
    </div>
  );
}
