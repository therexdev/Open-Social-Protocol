import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { create } from "zustand";
import { BROWSER_PLUGIN } from "../features/plugin/pluginRelease";
import { Icon } from "./Icon";

const keys = { plugin: "osp.web.plugin-promo-dismissed", osat: "osp.web.osat-promo-dismissed-v1" };
type Announcement = keyof typeof keys;
const useAnnouncements = create<{ dismissed: Announcement[]; dismiss(id: Announcement): void }>(set => ({
  dismissed: (Object.keys(keys) as Announcement[]).filter(id => { try { return localStorage.getItem(keys[id]) === "1"; } catch { return false; } }),
  dismiss(id) { set(state => ({ dismissed: [...state.dismissed, id] })); try { localStorage.setItem(keys[id], "1"); } catch { /* Session dismissal still works. */ } },
}));
export function AnnouncementCarousel() {
  const { dismissed, dismiss } = useAnnouncements();
  const items = (["osat", "plugin"] as Announcement[]).filter(id => !dismissed.includes(id));
  const [selected, setSelected] = useState(0);
  const touch = useRef<{ x: number; y: number } | undefined>(undefined);
  if (!items.length || (typeof location !== "undefined" && location.protocol === "chrome-extension:")) return null;
  const index = Math.min(selected, items.length - 1), id = items[index]!;
  const move = (delta: number) => setSelected((index + delta + items.length) % items.length);
  const osat = id === "osat";
  return <section className="announcement-carousel plugin-promo" aria-roledescription="carousel" aria-label="Open Social announcements"
    onTouchStart={event => { const t = event.touches[0]; if (t) touch.current = { x: t.clientX, y: t.clientY }; event.stopPropagation(); }}
    onTouchEnd={event => { const t = event.changedTouches[0], start = touch.current; touch.current = undefined;
      if (t && start && Math.abs(t.clientX - start.x) > 40 && Math.abs(t.clientX - start.x) > Math.abs(t.clientY - start.y)) move(t.clientX < start.x ? 1 : -1);
      event.stopPropagation(); }}>
    <button className="plugin-promo-close" type="button" aria-label={osat ? "Dismiss OSAT announcement" : "Dismiss browser plugin suggestion"} onClick={() => { dismiss(id); setSelected(0); }}><Icon name="close" size={14}/></button>
    <span className="plugin-promo-icon"><Icon name={osat ? "heart" : "puzzle"} size={24}/></span>
    <div className="plugin-promo-copy" aria-live="polite" aria-atomic="true">
      <span className="eyebrow">{osat ? "OPEN SOCIAL APPRECIATION TOKEN" : "BROWSER PLUGIN"}</span>
      <h2>{osat ? "Show your appreciation with OSAT." : "Take your network with you."}</h2>
      <p>{osat ? "Turn your favorite reactions into a little appreciation for the people behind the content." : "Bring Open Social into Facebook and X. Your people, beyond one website."}</p>
      <Link className="plugin-promo-link" to={osat ? "/settings?tipping=1" : BROWSER_PLUGIN.page}>{osat ? "Set up reaction tipping" : "Explore the plugin"}</Link>
      {items.length > 1 && <div className="announcement-controls"><button type="button" aria-label="Previous announcement" onClick={() => move(-1)}><Icon name="chevron" size={14}/></button>
        {items.map((item, i) => <button type="button" key={item} className="announcement-dot" aria-label={`Show ${item === "osat" ? "OSAT" : "browser plugin"} announcement`} aria-pressed={i === index} onClick={() => setSelected(i)}/>) }
        <button type="button" aria-label="Next announcement" onClick={() => move(1)}><Icon name="chevron" size={14}/></button></div>}
    </div>
  </section>;
}
