import { useEffect, useState } from "react";
import { fmtDateTime, timeAgo } from "@/lib/format";

export function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const update = () => setNow(Date.now());
    const id = setInterval(update, 30_000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return now;
}

export function StoryTime({ value, now, includeClock = false }: { value: number; now: number; includeClock?: boolean }) {
  return <time dateTime={new Date(value).toISOString()} title={fmtDateTime(value)}>{timeAgo(value, now, includeClock)}</time>;
}
