import { useSyncExternalStore } from "react";
import { Icon } from "../../components/Icon";
import { create } from "zustand";
export type FeedView = "feed" | "gallery";
export function loadFeedView(): FeedView {
  try { const saved = localStorage.getItem("osp.feed.view"); return saved === "gallery" ? saved : "feed"; }
  catch { return "feed"; }
}
export const useFeedView = create<{ view: FeedView; changeView: (view: FeedView) => void }>(set => ({
  view: loadFeedView(),
  changeView: view => {
    set({ view });
    try { localStorage.setItem("osp.feed.view", view); } catch { /* Keep the choice for this visit. */ }
  },
}));
export function FeedViewControl({ view, onChange }: { view: FeedView; onChange: (view: FeedView) => void }) {
  return <div className="feed-view-control" role="group" aria-label="Feed presentation">
    {([{ id: "feed", icon: "list", label: "Feed" }, { id: "gallery", icon: "grid", label: "Gallery" }] as const).map(item =>
      <button key={item.id} type="button" aria-pressed={view === item.id} onClick={() => onChange(item.id)}><Icon name={item.icon} size={18}/>{item.label}</button>)}
  </div>;
}

const watchMobile = (changed: () => void) => {
  const media = window.matchMedia?.("(max-width: 760px)");
  media?.addEventListener("change", changed);
  return () => media?.removeEventListener("change", changed);
};
/** Desktop keeps its preferred presentation; phones consistently use the normal feed. */
export function useEffectiveFeedView() {
  const view = useFeedView(state => state.view);
  const mobile = useSyncExternalStore(watchMobile, () => window.matchMedia?.("(max-width: 760px)").matches ?? false, () => false);
  return mobile ? "feed" : view;
}
