import { appPath } from "../util/appPath";
import { useMemo } from "react";
import { parseProfileUri } from "../api/profiles";
import { useProfiles } from "../stores/profiles";
import { ProfileImage } from "../features/profile/ProfileImage";
import type { CSSProperties } from "react";

const paths = {
  games: "M7 8h10a4 4 0 0 1 4 3l1 7a2 2 0 0 1-3.4 1.7L16 17H8l-2.6 2.7A2 2 0 0 1 2 18l1-7a4 4 0 0 1 4-3ZM7 11v5m-2.5-2.5h5M16 12h.01M19 15h.01M9 8V5h6",
  claims: "M4 4h16v12H9l-5 4V4Zm4 5 2 2 5-5M9 14h7",
  chevron: "m6 9 6 6 6-6",
  share: "M14 4 22 11 14 18v-4C8 14 5 16 2 20c0-8 4-12 12-12z",
  puzzle: "M3 9V4h5a3 3 0 1 1 6 0h5v5a3 3 0 1 1 0 6v5h-5a3 3 0 1 0-6 0H3v-5a3 3 0 1 0 0-6Z",
  mic: "M9 5a3 3 0 0 1 6 0v7a3 3 0 1 1-6 0zM5 11v1a7 7 0 0 0 14 0v-1M12 19v3m-4 0h8",
  camera: "M3 6h12v12H3zm12 4 6-4v12l-6-4",
  stop: "M5 5h14v14H5z",
  upload: "M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5",
  link: "M10 13a4 4 0 0 0 6 .4l4-4a4 4 0 0 0-6-6l-2 2m2 5a4 4 0 0 0-6-.4l-4 4a4 4 0 0 0 6 6l2-2",
  music: "M9 18V5l12-3v13M9 8l12-3M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0m12-3a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  spaces: "M5 3h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm11 0h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM5 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2Zm11 0h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2Z",
  grid: "M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z",
  list: "M8 5h13M8 12h13M8 19h13M3 5h.01M3 12h.01M3 19h.01",
  play: "m8 4 12 8-12 8z",
  photo: "M3 3h18v18H3zm0 13 5-5 4 4 4-5 5 6M8 7h.01",
  poll: "M5 20V10m7 10V4m7 16v-7M3 20h18",
  back: "M20 12H4m6-6-6 6 6 6",
  sendUp: "M12 19.5V4.5m-6.5 6.5L12 4.5l6.5 6.5",
  send: "m22 2-7 20-4-9-9-4zm0 0L11 13",
  compass: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0m-6-4-3 7-7 3 3-7z",
  up: "M12 20V4m-6 6 6-6 6 6",
  down: "M12 4v16m-6-6 6 6 6-6",
  home: "m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z",
  people: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  message: "M21 11.5a8.5 8.5 0 0 1-8.5 8.5H3l1.8-4A8.5 8.5 0 1 1 21 11.5ZM8 10h8m-8 4h5",
  profile: "M20 21v-2a6 6 0 0 0-6-6h-4a6 6 0 0 0-6 6v2M16 6a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  badge: "M18 9a6 6 0 1 1-12 0 6 6 0 0 1 12 0m-9 5-1 7 4-2 4 2-1-7m-6-5 2 2 4-4",
  search: "m21 21-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0",
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4",
  settings: "m9 3-1 3-3 1-2 3 2 2-1 3 2 3 3-1 2 3h3l1-3 3-1 2-3-2-2 1-3-2-3-3 1-2-3zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  token: "M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0M12 6v12m3-9h-4a2 2 0 0 0 0 4h2a2 2 0 0 1 0 4H9",
  wallet: "M20 8V5H5a2 2 0 0 0 0 4h16v11H5a2 2 0 0 1-2-2V7m18 6h-5v4h5m-3-2h.01",
  info: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 11v6m0-10h.01",
  plus: "M12 5v14M5 12h14",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  lock: "M5 10h14v11H5zm3 0V6a4 4 0 0 1 8 0v4m-4 5v2",
  globe: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M2 12h20M12 2a19 19 0 0 1 0 20 19 19 0 0 1 0-20",
  heart: "M12 21C9.5 19 3 15 2.6 9.4C2.2 5.6 4.8 3 8.2 3.8C10 4.2 11.2 5.7 12 7.2C13.1 4.5 15 3 17.6 3.8C21.4 4.5 22.5 7.9 21 11.6C19.5 15.4 14.6 19.1 12 21Z",
  refresh: "M20 7v5h-5M4 17v-5h5m10.2-5A8 8 0 0 0 5 6m-.2 11A8 8 0 0 0 19 18",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
  close: "m6 6 12 12M6 18 18 6",
  more: "M4 12h.01M12 12h.01M20 12h.01",
  shield: "m12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6zm-5 10 3 3 7-7",
  layers: "m12 2 10 5-10 5L2 7zm-10 10 10 5 10-5M2 17l10 5 10-5",
  kai: "M5 8C5 4 19 4 19 8v8c0 4-14 4-14 0ZM5 10H3v6h2m14-6h2v6h-2M4 10V4m16 6V4M8 9c0-2 8-2 8 0v6c0 2-8 2-8 0Z",
  spark: "m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z",
  edit: "m16 3 5 5-12 12-6 1 1-6zM14 5l5 5",
  check: "m5 12 4 4L19 6",
  clock: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2",
} as const;
export type IconName = keyof typeof paths;
export function Icon({ name, size = 20, className = "" }: { name: IconName; size?: number; className?: string }) {
  return <svg className={`icon ${className}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
export function BrandMark() {
  return <span className="brand-mark" aria-hidden="true"><img src={appPath("icons/os-icon-192.png")} width="32" height="32" alt=""/></span>;
}
export function Avatar({ account, name, large = false, preview = true }: { account: string; name?: string; large?: boolean; preview?: boolean }) {
  const uri = useProfiles(state => state.profiles[account]?.profileUri);
  const document = useMemo(() => parseProfileUri(uri), [uri]);
  const hue = [...account].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 0);
  const initials = (name && !name.includes("…") ? name.trim().split(/\s+/).slice(0, 2).map(x => [...x][0]).join("") : account.slice(0, 2)).toUpperCase();
  return <span className={`avatar${large ? " avatar-large" : ""}`} style={{ "--avatar-hue": hue } as CSSProperties} aria-hidden={preview ? undefined : true}><span aria-hidden="true">{initials || <Icon name="profile" />}</span>{document && (document.avatar || document.avatar_photo_hash?.length === 32) && <ProfileImage account={account} document={document} preview={preview}/>}</span>;
}
