import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { ALERT_LABELS, ALERT_SEVERITIES, type AlertSeverity } from "@convex/lib/newsClassification";

const DEVICE_KEY = "tape:alert-installation:v1";
const SEVERITY_KEY = "tape:alert-severity:v1";

function readSeverity(): AlertSeverity {
  try {
    const value = localStorage.getItem(SEVERITY_KEY);
    return ALERT_SEVERITIES.find((level) => level === value) ?? "urgent";
  } catch {
    return "urgent";
  }
}
const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function installation() {
  const existing = localStorage.getItem(DEVICE_KEY);
  if (existing) return existing;
  const id = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  localStorage.setItem(DEVICE_KEY, id);
  return id;
}

function encodeKey(key: ArrayBuffer) {
  return btoa(String.fromCharCode(...new Uint8Array(key))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function publicKey(key: string) {
  return Uint8Array.from(atob(key.replaceAll("-", "+").replaceAll("_", "/")), (char) => char.charCodeAt(0));
}

export function useUrgentAlerts() {
  const key = useQuery(api.alerts.config);
  const subscribe = useMutation(api.alerts.subscribe);
  const unsubscribe = useMutation(api.alerts.unsubscribe);
  const setMinimumSeverity = useMutation(api.alerts.setMinimumSeverity);
  const [minimumSeverity, setSeverity] = useState<AlertSeverity>(readSeverity);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [supported, setSupported] = useState(false);

  useEffect(() => {
    const available = Boolean(navigator.serviceWorker && "PushManager" in window && "Notification" in window);
    const setup = async () => {
      setSupported(available);
      if (!available || !key) return;
      const registration = await navigator.serviceWorker.getRegistration();
      const id = localStorage.getItem(DEVICE_KEY);
      const push = await registration?.pushManager.getSubscription();
      setEnabled(Boolean(push && id && Notification.permission === "granted"));
      if (!id) return;
      if (!push || Notification.permission !== "granted") {
        await unsubscribe({ installation: id });
        return;
      }
      const auth = push.getKey("auth");
      const p256dh = push.getKey("p256dh");
      if (!auth || !p256dh) return;
      await subscribe({ installation: id, endpoint: push.endpoint, keys: { auth: encodeKey(auth), p256dh: encodeKey(p256dh) }, timeZone: timeZone(), minimumSeverity: readSeverity() });
    };
    const sync = () => {
      if (document.visibilityState === "visible") void setup().catch(() => {});
    };
    void setup().catch(() => {});
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, [key, subscribe, unsubscribe]);

  const toggle = async () => {
    setMessage("");
    if (!key) return;
    if (!supported) {
      setMessage("Open Tape from your Home Screen to enable alerts.");
      return;
    }
    setBusy(true);
    try {
      const id = installation();
      if (enabled) {
        const registration = await navigator.serviceWorker.getRegistration();
        await (await registration?.pushManager.getSubscription())?.unsubscribe();
        setEnabled(false);
        await unsubscribe({ installation: id });
        return;
      }
      if (await Notification.requestPermission() !== "granted") {
        setMessage("Allow Tape notifications in your browser settings.");
        return;
      }
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration) throw new Error("Service worker unavailable");
      const worker = await navigator.serviceWorker.ready;
      const push = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey(key) });
      const auth = push.getKey("auth");
      const p256dh = push.getKey("p256dh");
      if (!auth || !p256dh) throw new Error("Missing push keys");
      await subscribe({ installation: id, endpoint: push.endpoint, keys: { auth: encodeKey(auth), p256dh: encodeKey(p256dh) }, timeZone: timeZone(), minimumSeverity: readSeverity() });
      setEnabled(true);
    } catch {
      setMessage("Couldn't update alerts. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const chooseSeverity = async (value: AlertSeverity) => {
    setBusy(true);
    setMessage("");
    try {
      const id = localStorage.getItem(DEVICE_KEY);
      if (id && enabled) await setMinimumSeverity({ installation: id, minimumSeverity: value });
      localStorage.setItem(SEVERITY_KEY, value);
      setSeverity(value);
    } catch {
      setMessage("Couldn't save your alert preference.");
    } finally {
      setBusy(false);
    }
  };

  return { enabled, busy, message, toggle, minimumSeverity, chooseSeverity, configured: Boolean(key) };
}

export function AlertSettings({
  enabled, busy, message, toggle, minimumSeverity, chooseSeverity,
}: ReturnType<typeof useUrgentAlerts>) {
  return (
    <>
      <fieldset disabled={busy} className="grid gap-1">
        <legend className="mb-2 text-xs font-medium text-muted-foreground">Minimum severity</legend>
        {[...ALERT_SEVERITIES].reverse().map((severity) => (
          <label key={severity} className="flex min-h-11 items-center gap-3 rounded-md px-2 text-sm hover:bg-muted">
            <input
              type="radio"
              name="notification-severity"
              value={severity}
              checked={minimumSeverity === severity}
              onChange={() => void chooseSeverity(severity)}
              className="size-4 accent-foreground"
            />
            {ALERT_LABELS[severity]}
          </label>
        ))}
      </fieldset>
      <button type="button" onClick={() => void toggle()} disabled={busy} className="mt-3 min-h-11 w-full rounded-lg bg-foreground px-4 text-sm font-semibold text-background disabled:opacity-50">
        {enabled ? "Turn off alerts" : "Enable alerts"}
      </button>
      {message && <p role="status" className="mt-3 text-xs text-muted-foreground">{message}</p>}
    </>
  );
}
