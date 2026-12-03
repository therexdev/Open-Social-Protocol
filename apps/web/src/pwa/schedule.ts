/** Registration can fetch an offline shell. Let initial rendering and loading
 * finish before starting that work; idle scheduling has a bounded fallback. */
export function schedulePwaRegistration(register: () => void, win: Window = window, doc: Document = document) {
  const idle = () => {
    if (typeof win.requestIdleCallback === "function") win.requestIdleCallback(register, { timeout: 5000 });
    else win.setTimeout(register, 2000);
  };
  if (doc.readyState === "complete") idle();
  else win.addEventListener("load", idle, { once: true });
}
