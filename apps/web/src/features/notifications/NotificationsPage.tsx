import { useEffect, useState, type ReactNode } from "react";
import { formatWalletAmount, toBase64url } from "@osp/sdk";
import { bytesOf } from "../../util/bytes";
import { Link } from "react-router-dom";
import type { NotificationView } from "../../api/indexer";
import { useServices } from "../../api/services";
import { AccountLink, Notice, Spinner } from "../../components/ui";
import { Avatar, Icon, type IconName } from "../../components/Icon";
import { errorMessage, formatDateTime, timeAgo } from "../../util/format";
import { useVault } from "../../vault/context";
import { useProfileName } from "../profile/useProfileName";
import { getSeenCursor, isNewerCursor, setSeenCursor } from "./badge";
import { subscribeLiveUpdates } from "../../api/liveUpdates";
import "./notifications.css";

const categories: Record<string, { title: string; icon: IconName }> = {
  friend_request: { title: "Friend request", icon: "people" },
  friend_accepted: { title: "A new connection", icon: "check" },
  appreciation: { title: "Appreciation received", icon: "heart" },
  reaction: { title: "A little appreciation", icon: "heart" },
  reply: { title: "New reply", icon: "message" },
  keys: { title: "Private sharing", icon: "lock" },
  role: { title: "Group update", icon: "people" },
  label: { title: "Post update", icon: "info" },
  recovery: { title: "Account recovery", icon: "shield" },
  device: { title: "Account security", icon: "shield" },
};

function wording(n: NotificationView, subject: string): ReactNode {
  switch (n.kind) {
    case "friend_request":
      return "sent you a friend request";
    case "friend_accepted":
      return "accepted your friend request";
    case "appreciation":
      return <>sent you <strong className="activity-amount">{formatWalletAmount(String(n.data.value ?? "0"), 8)} OSAT</strong> for your {subject}</>;
    case "reaction":
      return `appreciated your ${subject}`;
    case "reply":
      return `replied to your ${subject}`;
    case "keys":
      return "shared access to private posts with you";
    case "role":
      return "updated your role in a group";
    case "label":
      return "added a label to your post";
    case "recovery":
      return "made an update to your account recovery";
    case "device":
      return "updated a device linked to your account";
    default:
      return "shared an update with you";
  }
}

function Item({ n, fresh }: { n: NotificationView; fresh: boolean }) {
  const name = useProfileName(n.actor);
  const target = bytesOf(n.postId);
  const song = target.length === 33 && target[0] === 1;
  const songComment = target.length === 65 && target[0] === 2;
  const link = songComment ? `/music/${toBase64url(target.slice(1, 33))}#track-comments` : song ? `/music/${toBase64url(target.slice(1))}` : `/post/${n.postId}`;
  const category = categories[n.kind] ?? { title: "Activity", icon: "bell" as const };
  const subject = songComment || n.data?.comment ? "comment" : song ? "track" : "post";
  const action = n.kind === "friend_request" ? { href: "/friends", label: "View request", icon: "people" as const }
    : n.postId ? { href: link, label: songComment ? "View comments" : song ? "Open track" : "View post", icon: songComment ? "message" as const : song ? "music" as const : "list" as const }
    : undefined;
  const timestamp = Number(n.timestamp);
  return (
    <li className={`activity-card${fresh ? " activity-card-new" : ""}`}>
      <Link className="activity-avatar" to={`/u/${n.actor}`} aria-label={`View ${name}'s profile`}>
        <Avatar account={n.actor} name={name} preview={false}/>
        <span className="activity-type-icon" aria-hidden="true"><Icon name={category.icon} size={14}/></span>
      </Link>
      <div className="activity-card-content">
        <div className="activity-card-top">
          <div className="activity-card-label"><span className="activity-kind">{category.title}</span>{fresh && <span className="activity-new">New</span>}</div>
          <time className="activity-time" dateTime={Number.isFinite(timestamp) && timestamp > 0 ? new Date(timestamp).toISOString() : undefined} title={formatDateTime(n.timestamp)}>{timeAgo(n.timestamp)}</time>
        </div>
        <p className="activity-description"><AccountLink account={n.actor} name={name}/> {wording(n, subject)}.</p>
        {action && <Link className="activity-action" to={action.href}><Icon name={action.icon} size={16}/>{action.label}</Link>}
      </div>
    </li>
  );
}

export function NotificationsPage() {
  const { indexer } = useServices();
  const account = useVault((s) => s.account);
  const [items, setItems] = useState<NotificationView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>();
  const [seen, setSeen] = useState<string | undefined>();

  useEffect(() => {
    let cancelled = false;
    let busy = false;
    const visible = () => document.visibilityState !== "hidden";
    setItems([]);
    setSeen(account ? getSeenCursor(account) : undefined);
    setError(undefined);
    const load = async () => {
      if (!account || busy || !visible()) return;
      busy = true;
      try {
        const page = await indexer.notifications(account, { limit: 50 });
        if (cancelled) return;
        const notifications = [...page.items].reverse();
        setItems(notifications);
        setError(undefined);
        // A background tab or a response arriving after navigation has not been viewed.
        if (notifications[0] && visible()) setSeenCursor(account, notifications[0].id);
      } catch (e) {
        if (!cancelled) setError(errorMessage(e));
      } finally {
        busy = false;
        if (!cancelled) setLoading(false);
      }
    };
    setLoading(true);
    void load();
    const refresh = () => void load();
    const stop = subscribeLiveUpdates(indexer, refresh);
    return () => { cancelled = true; stop(); };
  }, [account, indexer]);

  return (
    <div className="page notifications-page">
      <header className="activity-header">
        <span className="activity-header-icon" aria-hidden="true"><Icon name="bell" size={28}/></span>
        <div><h1>Activity</h1><p>The latest from your people and posts.</p></div>
      </header>
      {error && <Notice kind="error">{error}</Notice>}
      {loading && <div className="activity-loading"><Spinner label="Loading your activity"/></div>}
      {!loading && !error && items.length === 0 && <div className="activity-empty">
        <span className="activity-empty-icon" aria-hidden="true"><Icon name="bell" size={30}/></span>
        <h2>You’re all caught up</h2><p>Friend requests, replies and appreciation will appear here.</p>
        <Link className="activity-action" to="/">Explore your feed</Link>
      </div>}
      {items.length > 0 && <div className="activity-list-heading"><h2>Recent activity</h2></div>}
      <ul className="activity-list" aria-label="Recent notifications">
        {items.map((n) => (
          <Item key={n.id} n={n} fresh={isNewerCursor(n.id, seen)} />
        ))}
      </ul>
    </div>
  );
}
