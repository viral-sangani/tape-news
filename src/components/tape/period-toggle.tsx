import { useId } from "react";
import { motion } from "motion/react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

/** Segmented control with a sliding highlight. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  compact = false,
  className,
}: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  compact?: boolean;
  className?: string;
}) {
  const id = useId();
  return (
    <ToggleGroup
      aria-label={label}
      value={[value]}
      onValueChange={(v) => {
        const next = v[0] as T | undefined;
        if (next) onChange(next);
      }}
      className={cn("grid w-full gap-1 rounded-xl bg-muted p-1", className)}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((p) => (
        <ToggleGroupItem
          key={p}
          value={p}
          className={cn(
            "relative min-w-0 rounded-lg px-0 font-medium text-muted-foreground hover:bg-transparent aria-pressed:bg-transparent aria-pressed:text-foreground data-[state=on]:bg-transparent",
            compact ? "h-9 text-xs" : "h-10 text-[13px]",
          )}
        >
          {value === p && (
            <motion.span
              layoutId={`seg-pill-${id}`}
              className="absolute inset-0 rounded-lg bg-accent shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
              transition={{ type: "spring", stiffness: 500, damping: 38 }}
            />
          )}
          <span className="relative z-10">{p}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
