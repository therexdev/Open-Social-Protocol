import { appRoute } from "../../util/appPath";
/** Unread notification count: indexer cursor vs. the locally stored "seen" cursor (no secrets). */
import { useEffect, useState } from "react";
import { useServices } from "../../api/services";
import { useVault } from "../../vault/context";
import { safeLocalStorage } from "../../util/webStorage";
import { subscribeLiveUpdates } from "../../api/liveUpdates";
import { useToasts } from "../../stores/toasts";

const storage = safeLocalStorage();

export function seenKey(account: string): string {
  return `osp.web.seen.${account}`;
}

export function getSeenCursor(account: string): string | undefined {
  return storage.getItem(seenKey(account)) ?? undefined;
}

export function isNewerCursor(cursor: string, seen?: string): boolean {
  return /^\d+$/.test(cursor) && (seen === undefined || !/^\d+$/.test(seen) || BigInt(cursor) > BigInt(seen));
}

export function setSeenCursor(account: string, cursor: string): void {
  if (!isNewerCursor(cursor, getSeenCursor(account))) return;
  storage.setItem(seenKey(account), cursor);
  window.dispatchEvent(new CustomEvent("osp:seen", { detail: { account, cursor } }));
}

export function useNotificationsBadge(pollMs?: number): number {
  const account = useVault((s) => s.account);
  const status = useVault((s) => s.status);
  const { indexer } = useServices();
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!account || status !== "unlocked" || !indexer.configured) {
      setUnread(0);
      return;
    }
    let cancelled = false;
    let busy = false;
    let latest: { id: string; timestamp: string }[] = [];
    let lastId: string | undefined;
    const visible = () => document.visibilityState !== "hidden";
    setUnread(0);
    const recount = () => {
      const seen = getSeenCursor(account);
      setUnread(latest.filter(n => isNewerCursor(n.id, seen) && (seen !== undefined || Number(n.timestamp) > Date.now() - 7 * 86_400_000)).length);
    };
    const refresh = async () => {
      if (busy || navigator.onLine === false) return;
      busy = true;
      try {
        const since = getSeenCursor(account);
        const page = await indexer.notifications(account, { ...(since && { since }), limit: 100 });
        if (!cancelled) {
          latest = page.items; recount(); // Activity may have cleared the cursor in flight.
          const fresh = page.items.filter(n => lastId !== undefined && isNewerCursor(n.id, lastId) && isNewerCursor(n.id, getSeenCursor(account)) && n.actor !== account && ["friend_request", "friend_accepted", "reaction", "reply", "appreciation"].includes(n.kind));
          if (fresh.length && visible() && !appRoute(window.location.pathname).startsWith("/notifications")) {
            const friend = fresh.length === 1 && fresh[0]!.kind === "friend_request";
            useToasts.getState().push({ id: `activity:${account}`, kind: "info", title: friend ? "New friend request" : "New activity", message: friend ? "Someone sent you a friend request." : `${fresh.length} new ${fresh.length === 1 ? "notification" : "notifications"}.`, href: friend ? "/friends" : "/notifications" });
          }
          for (const n of page.items) if (isNewerCursor(n.id, lastId)) lastId = n.id;
          lastId ??= "0";
        }
      } catch {
        // A brief connection failure must not erase an existing unread badge.
      } finally { busy = false; }
    };
    void refresh();
    // Other views sleep in hidden tabs; the unread tab counter still needs updates.
    const timer = window.setInterval(() => { if (pollMs || !visible()) void refresh(); }, pollMs ?? 30_000);
    const stop = subscribeLiveUpdates(indexer, () => { void refresh(); });
    const onSeen = (event: Event) => {
      if ((event as CustomEvent<{ account: string }>).detail?.account === account) recount();
    };
    const onStorage = (event: StorageEvent) => { if (event.key === seenKey(account)) recount(); };
    const onPush = (event: MessageEvent) => { if (event.data?.type === "PUSH_ACTIVITY" && event.data.account === account) void refresh(); };
    window.addEventListener("storage", onStorage);
    window.addEventListener("osp:seen", onSeen);
    navigator.serviceWorker?.addEventListener?.("message", onPush);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      stop();
      window.removeEventListener("osp:seen", onSeen);
      window.removeEventListener("storage", onStorage);
      navigator.serviceWorker?.removeEventListener?.("message", onPush);
    };
  }, [account, status, indexer, pollMs]);
  return unread;
}
