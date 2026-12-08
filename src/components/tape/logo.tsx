import { useState } from "react";
import { cn } from "@/lib/utils";

/** Company logo on a white tile, with a monogram fallback. */
export function Logo({ src, symbol, className }: { src: string | null | undefined; symbol: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  const base = cn("flex shrink-0 items-center justify-center overflow-hidden rounded-full", className ?? "size-9");
  if (!src || failed) {
    return (
      <span aria-hidden className={cn(base, "bg-muted text-[11px] font-semibold text-muted-foreground")}>
        {symbol.slice(0, 2)}
      </span>
    );
  }
  return (
    <span aria-hidden className={cn(base, "bg-white ring-1 ring-black/5")}>
      {/* eslint-disable-next-line @next/next/no-img-element -- remote logos from many hosts */}
      <img
        src={src}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="size-full object-cover"
      />
    </span>
  );
}
