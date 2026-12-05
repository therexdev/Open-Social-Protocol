import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { PostView } from "../../api/indexer";
import { useServices } from "../../api/services";
import { useVault } from "../../vault/context";
import { useSettings } from "../../stores/settings";
import { Button, Empty, Notice, Spinner } from "../../components/ui";
import { Icon } from "../../components/Icon";
import { usePagedPosts } from "../feed/FeedPage";
import { FeedLoadMore } from "../feed/FeedLoadMore";
import { MasonryFeed } from "../feed/MasonryFeed";
import { DeferredFeedItem } from "../feed/DeferredFeedItem";
import { OpenedPostCard } from "../feed/PostCard";
import { usePostContent } from "../feed/usePostContent";
import { isImageMedia, loadImagePage } from "./imageFeed";

const version = (post: PostView) => `${post.postId}:${post.contentHash}:${post.state}`;
const imageLoadingSlot = <div className="image-load-slot" aria-hidden="true"/>;
function ImagePost({ post, report, refresh }: { post: PostView; report: (id: string, found: boolean) => void; refresh: () => void }) {
  const content = usePostContent(post);
  const found = (content?.status === "plain" || content?.status === "decrypted") && content.content.media.some(isImageMedia);
  useEffect(() => { if (content) report(version(post), found); }, [post, content, found, report]);
  if (!content) return imageLoadingSlot;
  if (!found || !(content?.status === "plain" || content?.status === "decrypted")) return null;
  // Show the original accessible post, with only its images in this visual feed.
  return <OpenedPostCard presentation="image" post={post} content={{ ...content, content: { ...content.content, media: content.content.media.filter(isImageMedia) } }} onChanged={refresh}/>;
}
function ImageFeed({ scope, viewer }: { scope: "public" | "friends"; viewer?: string }) {
  const { indexer } = useServices(), muted = useSettings(state => state.muted);
  const feed = usePagedPosts((cursor, progress) => loadImagePage(query => indexer.feed(query), { scope, viewer, cursor }, progress), [indexer, scope, viewer], { indexer, deferNew: () => true });
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const report = useCallback((id: string, found: boolean) => setChecked(previous => previous[id] === found ? previous : { ...previous, [id]: found }), []);
  const refresh = useCallback(() => { void feed.refresh(true); }, [feed.refresh]);
  const candidates = feed.items.filter(post => !muted.includes(post.author));
  const found = candidates.some(post => checked[version(post)]);
  return <>
    {scope === "friends" && !viewer && <Notice>Unlock your account to see your friends’ images. <Link to="/welcome">Unlock account</Link></Notice>}
    {feed.newCount > 0 && <Button onClick={() => { void feed.refresh(); window.scrollTo({ top: 0 }); }}>New posts available · Show latest</Button>}
    {feed.error && <Notice kind="error">{feed.error} <Button onClick={() => void (feed.hasMore ? feed.more() : feed.refresh())}>Retry</Button></Notice>}
    <MasonryFeed enabled>{candidates.map((post, index) => <DeferredFeedItem key={version(post)} active eager={index < 6} placeholder={imageLoadingSlot}>
      <ImagePost post={post} report={report} refresh={refresh}/>
    </DeferredFeedItem>)}</MasonryFeed>
    {feed.loading && <Spinner label="Finding images"/>}
    {!feed.loading && !found && !feed.error && candidates.every(post => checked[version(post)] !== undefined) && !(scope === "friends" && !viewer) && <Empty>{feed.hasMore ? "No images in these recent posts. Keep exploring below." : "No images yet. Share the first one."}</Empty>}
    <FeedLoadMore active hasMore={feed.hasMore} loading={feed.loading} error={feed.error} more={feed.more}/>
  </>;
}
export function ImagesPage() {
  const [params] = useSearchParams(), viewer = useVault(state => state.status === "unlocked" ? state.account : undefined);
  const scope = params.get("feed") === "friends" ? "friends" : "public";
  return <section className="page images-page">
    <div className="images-toolbar"><h1><Icon name="photo"/>Images</h1><Link className="btn btn-ghost" to={`/compose${scope === "friends" ? "?audience=friends" : ""}`}><Icon name="plus" size={17}/>Add images</Link></div>
    <ImageFeed key={`${scope}:${viewer ?? "guest"}`} scope={scope} viewer={viewer}/>
  </section>;
}
