import { useSettings } from "../stores/settings";
/** Browsers expose duration, not motor amplitude. Unsupported devices stay silent. */
export function hapticFeedback(kind: "open" | "target" = "target") {
  const strength = useSettings.getState().hapticStrength ?? 3;
  if (!strength || typeof navigator.vibrate !== "function") return;
  try { navigator.vibrate((kind === "open" ? [0, 20, 45, 75] : [0, 12, 28, 48])[strength] ?? 0); } catch { /* optional hardware */ }
}
