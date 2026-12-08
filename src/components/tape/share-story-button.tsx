import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { Share2, X } from "lucide-react";

export function ShareStoryButton({ storyId, title }: { storyId: string; title: string }) {
  const [copied, setCopied] = useState(false);
  const [manualLink, setManualLink] = useState<string | null>(null);
  const sharing = useRef(false);

  useEffect(() => {
    if (!copied) return;
    const timeout = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  const share = async () => {
    if (sharing.current) return;
    sharing.current = true;
    setCopied(false);
    setManualLink(null);
    const url = new URL("/", window.location.origin);
    url.searchParams.set("story", storyId);

    try {
      const data = { title, url: url.href };
      if (typeof navigator.share === "function") {
        try {
          await navigator.share(data);
          return;
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") return;
        }
      }
      try {
        await navigator.clipboard.writeText(data.url);
        setCopied(true);
      } catch {
        setManualLink(data.url);
      }
    } finally {
      sharing.current = false;
    }
  };

  return (
    <div className="relative">
      <motion.button
        type="button"
        aria-label="Share story"
        onClick={share}
        whileTap={{ scale: 0.92 }}
        className="flex h-11 w-11 items-center justify-center rounded-full"
      >
        <Share2 className="size-5" strokeWidth={2} />
      </motion.button>
      {copied && (
        <span role="status" className="pointer-events-none absolute right-0 bottom-12 z-10 whitespace-nowrap rounded-full border bg-background px-3 py-1.5 text-xs font-medium text-foreground shadow-sm">
          Link copied
        </span>
      )}
      {manualLink && (
        <div className="absolute right-0 bottom-12 z-10 flex w-64 max-w-[calc(100vw-60px)] items-center gap-1 rounded-xl border bg-background px-2 py-1 text-foreground shadow-sm">
          <input
            aria-label="Story link"
            className="min-w-0 flex-1 rounded-md border px-2 py-2 text-sm"
            readOnly
            value={manualLink}
            onFocus={(event) => event.currentTarget.select()}
          />
          <button type="button" onClick={() => setManualLink(null)} aria-label="Close link" className="flex size-11 shrink-0 items-center justify-center rounded-full">
            <X className="size-4" />
          </button>
        </div>
      )}
    </div>
  );
}
