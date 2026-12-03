// Reserve bandwidth for visible posts instead of starting every image at once.
type Waiting = { start: () => void; priority: () => number };
const pending: Waiting[] = [];
let active = 0;
const MAX_LOADS = 4;
function drain() {
  while (active < MAX_LOADS && pending.length) {
    // Re-evaluate the viewport when a slot opens, including after a fast scroll.
    pending.sort((a, b) => b.priority() - a.priority());
    pending.shift()!.start();
  }
}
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
      void Promise.resolve().then(load).then(resolve, reject).finally(() => { active--; drain(); });
    };
    if (signal.aborted) { cancel(); return; }
    signal.addEventListener("abort", cancel, { once: true });
    pending.push(waiting); drain();
  });
}
