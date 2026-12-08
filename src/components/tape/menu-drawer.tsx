import { useRef } from "react";
import { Bell, Bookmark, ChevronRight, Heart, Menu, X } from "lucide-react";
import { useTheme } from "next-themes";
import { AlertSettings, type useUrgentAlerts } from "./urgent-alerts";
import type { StoryCollection } from "./story-library";

const themes = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
] as const;

const collectionItems = [
  { id: "liked", label: "Liked posts", Icon: Heart },
  { id: "bookmarked", label: "Bookmarked posts", Icon: Bookmark },
] as const;

const menuRow = "flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-semibold hover:bg-muted";

export function MenuDrawer({ onOpenCollection, alerts }: {
  onOpenCollection: (collection: StoryCollection) => void;
  alerts: ReturnType<typeof useUrgentAlerts>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { theme, setTheme } = useTheme();
  const close = () => dialog.current?.close();

  return (
    <>
      <button type="button" aria-label="Open menu" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}
        className="flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-muted">
        <Menu className="size-5" />
      </button>
      <dialog
        ref={dialog}
        aria-label="Tape menu"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => { if (event.target === event.currentTarget) close(); }}
        className="fixed inset-y-0 right-auto left-[max(0px,calc((100vw_-_480px)/2))] m-0 h-dvh max-h-none w-[min(86vw,336px)] max-w-none overflow-y-auto overscroll-contain border-r bg-background p-0 text-foreground shadow-xl backdrop:bg-black/50 motion-safe:animate-in motion-safe:slide-in-from-left motion-safe:duration-200"
      >
        <div className="min-h-full px-4 pt-[max(env(safe-area-inset-top),12px)] pb-[max(env(safe-area-inset-bottom),16px)]">
          <div className="mb-5 flex items-center justify-between pl-3">
            <h2 className="font-heading text-2xl font-semibold">Menu</h2>
            <button type="button" aria-label="Close menu" onClick={close} className="flex size-11 items-center justify-center rounded-full hover:bg-muted">
              <X className="size-5" />
            </button>
          </div>

          <fieldset className="mx-3 mb-5">
            <legend className="mb-2 text-sm font-semibold">Appearance</legend>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
              {themes.map(({ value, label }) => (
                <label key={value} className="cursor-pointer">
                  <input className="peer sr-only" type="radio" name="tape-theme" value={value}
                    checked={(theme ?? "system") === value} onChange={() => setTheme(value)} />
                  <span className="flex min-h-11 items-center justify-center rounded-lg px-2 text-sm text-muted-foreground peer-checked:bg-background peer-checked:font-semibold peer-checked:text-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
                    {label}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          {collectionItems.map(({ id, label, Icon }) => (
            <button key={id} type="button" className={menuRow} onClick={() => { close(); onOpenCollection(id); }}>
              <Icon className="size-5" />
              <span className="grow">{label}</span>
              <ChevronRight className="size-4 text-muted-foreground" />
            </button>
          ))}

          {alerts.configured && (
            <details className="group mt-1 border-t pt-1">
              <summary className={`${menuRow} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
                <Bell className="size-5" fill={alerts.enabled ? "currentColor" : "none"} />
                <span className="grow">Notifications</span>
                <ChevronRight className="size-4 text-muted-foreground group-open:rotate-90" />
              </summary>
              <div className="px-3 pb-2 pt-2">
                <AlertSettings {...alerts} />
              </div>
            </details>
          )}
        </div>
      </dialog>
    </>
  );
}
