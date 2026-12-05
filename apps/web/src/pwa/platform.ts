export type InstallPlatform = "ios" | "android" | "desktop";
export function installPlatform(): InstallPlatform {
  if (/iPad|iPhone|iPod/i.test(navigator.userAgent) || navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) return "ios";
  return /Android/i.test(navigator.userAgent) ? "android" : "desktop";
}
