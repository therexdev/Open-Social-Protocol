import { useEffect, useRef } from "react";
import type { IndexerClient } from "./indexer";

type Source = Pick<IndexerClient, "configured"> & Partial<Pick<IndexerClient, "watchPrivateUpdates">>;
type Listener = () => void;
const connections = new WeakMap<Source, { listeners: Set<Listener>; stop: () => void }>();

/** One block-change connection per indexer, shared by every mounted social view.
 * The existing endpoint carries only a block cursor, despite its historical name.
 * Polling also recovers on older servers, missed wakeups and proxy interruptions. */
export function subscribeLiveUpdates(source: Source, listener: Listener): () => void {
  if (!source.configured) return () => {};
  let connection = connections.get(source);
  if (!connection) {
    const listeners = new Set<Listener>();
    let stopWatch: (() => void) | undefined;
    let closed = false;
    let timer: number | undefined;
    const visible = () => document.visibilityState !== "hidden" && navigator.onLine !== false;
    const wake = () => {
      if (closed || !visible()) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(wake, 10_000);
      for (const fn of listeners) fn();
    };
    const resume = () => {
      stopWatch?.(); stopWatch = undefined;
      window.clearTimeout(timer);
      if (visible()) { stopWatch = source.watchPrivateUpdates?.(wake); wake(); }
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    window.addEventListener("offline", resume);
    window.addEventListener("focus", wake);
    connection = { listeners, stop: () => {
      closed = true; stopWatch?.(); window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", resume);
      window.removeEventListener("focus", wake);
    } };
    connections.set(source, connection);
    if (visible()) { timer = window.setTimeout(wake, 10_000); stopWatch = source.watchPrivateUpdates?.(wake); }
  }
  connection.listeners.add(listener);
  const current = connection;
  return () => {
    current.listeners.delete(listener);
    if (!current.listeners.size) { current.stop(); connections.delete(source); }
  };
}

/** Coalesce overlapping wakeups; retain one follow-up if data changes during a read. */
export function useLiveRefresh(source: Source | undefined, refresh: () => void | Promise<unknown>, enabled = true): void {
  const latest = useRef(refresh); latest.current = refresh;
  useEffect(() => {
    if (!source || !enabled) return;
    let active = true, busy = false, again = false;
    const run = async () => {
      if (!active || document.visibilityState === "hidden") return;
      if (busy) { again = true; return; }
      busy = true;
      try { await latest.current(); } catch { /* Each view keeps its last successful data. */ }
      finally {
        busy = false;
        if (active && again) { again = false; void run(); }
      }
    };
    const stop = subscribeLiveUpdates(source, () => { void run(); });
    return () => { active = false; stop(); };
  }, [source, enabled]);
}
