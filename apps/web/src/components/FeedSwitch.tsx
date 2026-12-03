import { useLocation, useNavigate } from "react-router-dom";

/** Public is the left/default position; Private opens the friends feed. */
export function FeedSwitch() {
  const location = useLocation(), navigate = useNavigate();
  const feedPath = ["/videos", "/images"].includes(location.pathname) ? location.pathname : "/";
  const privateFeed = ["/", "/videos", "/images"].includes(location.pathname) && new URLSearchParams(location.search).get("feed") === "friends";
  return <button type="button" className={`feed-switch${privateFeed ? " is-private" : ""}`} role="switch"
    aria-label="Private feed" aria-checked={privateFeed} title={privateFeed ? "Show public posts" : "Show friends only"}
    onClick={() => navigate(privateFeed ? feedPath : `${feedPath}?feed=friends`, { replace: ["/", "/videos", "/images"].includes(location.pathname) })}>
    <span className="feed-switch-position" aria-hidden="true">{privateFeed ? "Private" : "Public"}</span>
  </button>;
}
