// Reserve bandwidth for visible posts instead of starting every image at once.
type Waiting = { start: () => void; priority: () => number };
const pending: Waiting[] = [];
let active = 0;
let upgrading = 0;
const MAX_LOADS = 6;
function drain() {
  while (active < MAX_LOADS && pending.length) {
    // Re-evaluate the viewport when a slot opens, including after a fast scroll.
    pending.sort((a, b) => b.priority() - a.priority());
    // Two originals may upgrade together, leaving four lanes for small previews.
    const next = pending.findIndex(item => item.priority() >= 0 || upgrading < 2);
    if (next < 0) return;
    pending.splice(next, 1)[0]!.start();
  }
}
/** A zoom request can promote an already queued shared original. */
export function refreshMediaLoadPriorities() { queueMicrotask(drain); }
export function queueMediaLoad<T>(signal: AbortSignal, load: () => Promise<T>, priority: () => number = () => 0): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const waiting: Waiting = { start: () => start(), priority };
    const cancel = () => {
      const position = pending.indexOf(waiting);
      if (position >= 0) pending.splice(position, 1);
      reject(signal.reason ?? new DOMException("Media loading cancelled", "AbortError"));
    };
    const start = () => {
      signal.removeEventListener("abort", cancel);
      if (signal.aborted) { cancel(); return; }
      active++;
      const upgrade = priority() < 0;
      if (upgrade) upgrading++;
      void Promise.resolve().then(load).then(resolve, reject).finally(() => { active--; if (upgrade) upgrading--; drain(); });
    };
    if (signal.aborted) { cancel(); return; }
    signal.addEventListener("abort", cancel, { once: true });
    pending.push(waiting); drain();
  });
}
