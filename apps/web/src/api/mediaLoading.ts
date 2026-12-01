// Reserve bandwidth for visible posts instead of starting every image at once.
const pending: Array<() => void> = [];
let active = 0;
const MAX_LOADS = 4;
function drain() {
  while (active < MAX_LOADS && pending.length) pending.shift()!();
}
export function queueMediaLoad<T>(signal: AbortSignal, load: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const cancel = () => {
      const position = pending.indexOf(start);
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
    pending.push(start); drain();
  });
}
