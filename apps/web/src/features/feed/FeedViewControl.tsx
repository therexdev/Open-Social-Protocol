import { Icon } from "../../components/Icon";
export type FeedView = "feed" | "cards" | "gallery";
export function loadFeedView(): FeedView {
  try { const saved = localStorage.getItem("osp.feed.view"); return saved === "cards" || saved === "gallery" ? saved : "feed"; }
  catch { return "feed"; }
}
export function FeedViewControl({ view, onChange }: { view: FeedView; onChange: (view: FeedView) => void }) {
  return <div className="feed-view-control" role="group" aria-label="Feed presentation">
    {([{ id: "feed", icon: "list", label: "Feed" }, { id: "cards", icon: "layers", label: "Cards" }, { id: "gallery", icon: "grid", label: "Gallery" }] as const).map(item =>
      <button key={item.id} type="button" aria-pressed={view === item.id} onClick={() => onChange(item.id)}><Icon name={item.icon} size={18}/>{item.label}</button>)}
  </div>;
}
