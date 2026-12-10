import { CollectionMedia } from "./CollectionMedia";
import {StoredLinkPreview} from "../links/LinkPreview";
import { ShareMenu, type ShareControl } from "./ShareMenu";
import { PostActionMenu, POST_CONTROL } from "./PostActionMenu";
import { usePostFlip } from "./usePostFlip";
import { usePostExperience } from "./PostExperience";
import { useCanAct } from "../session";
const loadPostKaiPanel = () => import("../kai/PostKaiPanel");
const PostKaiPanel = lazy(loadPostKaiPanel);
import { QuotePreview } from "./QuotePreview";
import { PostEditLink } from "../post/PostEditLink";
import { InlineClaim } from "../games/InlineClaim";
const CLAIM_MARKER = "osp:claim:v1";
import { PollCard } from "../polls/PollCard";
import { OsatEarned } from "../tipping/OsatEarned";
import { PostEconomyActions } from "../tokens/PostEconomyActions";
/** One post in a list or on its page: author, audience, decrypted body, media, reactions. */
import { lazy, Suspense, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AUDIENCE, LIFECYCLE } from "@osp/sdk";
import type { PostView } from "../../api/indexer";
import { useServices } from "../../api/services";
import { useSettings } from "../../stores/settings";
import { ReactionPicker, type ReactionControl } from "./ReactionPicker";
import { toBase64url } from "../../util/bytes";
import { ClipPlayer } from "../media/ClipPlayer";
import { posterReference } from "../media/posterReference";
import { MediaPhoto } from "../../components/MediaPhoto";
import { ZoomableImage } from "../../components/ZoomableImage";
import { formatDateTime, timeAgo } from "../../util/format";
import { Avatar, Icon } from "../../components/Icon";
import { AccountLink, Button, Details } from "../../components/ui";
import { useProfileName } from "../profile/useProfileName";
import { usePostContent } from "./usePostContent";
import { useLivePostStats } from "./useLivePostStats";
import type { OpenedContent, PostContent } from "../../api/decrypt";
import { PostText } from "./PostText";
import { imageCaption } from "../media/imageCaption";

export function audienceLabel(audience: number): string {
  if (audience === AUDIENCE.EVERYONE) return "Everyone";
  if (audience === AUDIENCE.FRIENDS) return "Friends";
  return "Selected people";
}

function MediaList({ content, reel, imagePost = false, eagerMedia = false }: { content: OpenedContent; reel?: { active: boolean; nearby?: boolean; mediaIndex: number }; imagePost?: boolean; eagerMedia?: boolean }) {
  const [shown, setShown] = useState<Record<number, boolean>>({});
  if (!content.media || content.media.length === 0) return null;
  return (
    <ul className="media-list">
      {content.media.map((item, index) => {
        if (reel && index !== reel.mediaIndex) return null;
        const url = item.locations?.[0];
        if (url && (url.startsWith("osp-clip://") || url.startsWith("osp-file:"))) return <li key={url} className={`media-item${item.mime?.startsWith("video/") ? " post-visual-media" : ""}`}><ClipPlayer media={{
          url, mime: item.mime, size: Number(item.size), contentHash: item.content_hash, altText: item.alt_text,
          videoPoster: posterReference(item),
          ...(item.mediaKey && { encryption: { key: toBase64url(item.mediaKey), nonce: toBase64url(item.nonce) } }),
        }} playbackActive={reel?.active} preloadNearby={reel?.nearby}/></li>;
        const isImage = (item.mime ?? "").startsWith("image/");
        if ((url?.startsWith("ipfs://") || url?.startsWith("osp-photo://")) && isImage) return <li key={url} className="media-item post-visual-media"><MediaPhoto eager={eagerMedia} preview={!imagePost} location={url} hash={toBase64url(item.content_hash)} mime={item.mime} size={Number(item.size) || undefined} thumbnail={posterReference(item)} alt={item.alt_text} encryption={item.mediaKey ? { key: toBase64url(item.mediaKey), nonce: toBase64url(item.nonce) } : undefined}/></li>;
        return (
          <li key={index} className={`media-item${isImage ? " post-visual-media" : ""}`}>
            {url ? (
              <a href={url} target="_blank" rel="noreferrer noopener">
                {item.alt_text || url}
              </a>
            ) : (
              <span>{item.alt_text || "attachment"}</span>
            )}
            <span className="muted"> {item.mime}{item.size ? `, ${item.size} bytes` : ""}</span>
            {url && isImage && (
              <>
                {" "}
                <Button variant="ghost" onClick={() => setShown((s) => ({ ...s, [index]: !s[index] }))}>
                  {shown[index] ? "Hide image" : "Show image"}
                </Button>
                {shown[index] && <ZoomableImage src={url} alt={item.alt_text || "Attached photo"} className="media-preview" />}
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function PostBody({ content, expanded = false, reel }: { content: PostContent | undefined; expanded?: boolean; reel?: { active: boolean; nearby?: boolean; mediaIndex: number } }) {
  if (!content) return <div className="post-opening" role="status" aria-label="Opening post"><span className="skeleton skeleton-line"/><span className="skeleton skeleton-line short"/></div>;
  switch (content.status) {
    case "plain":
    case "decrypted":
      return (
        <div className="post-body">
          {reel ? <div className="reel-caption"><PostText text={content.content.text} expanded={expanded}/></div> : <PostText text={content.content.text} expanded={expanded}/>}
          {!reel && <StoredLinkPreview raw={content.content.link_preview} text={content.content.text} hasMedia={!!content.content.media?.length}/>}
          <MediaList content={content.content} reel={reel}/>
        </div>
      );
    case "tombstone":
      return (
        <p className="post-state">
          This post was deleted by its author. Copies that were already downloaded or seen by others may still exist; the network cannot erase them.
        </p>
      );
    case "hidden":
      return <p className="post-state">The author hid this post.</p>;
    case "unavailable":
      return <p className="post-state">The author marked this post as unavailable{content.reason ? `: ${content.reason}` : "."}</p>;
    case "locked":
    case "no-key":
      return (
        <p className="post-state">
          <Icon name="lock" size={18}/>{" "}
          {content.message}
        </p>
      );
    default:
      return <p className="post-state">{content.message}</p>;
  }
}

/** The Images feed opens the complete post; the image itself is not a lightbox control. */
function ImagePostBody({ content, eagerMedia }: { content: OpenedContent; eagerMedia?: boolean }) {
  const images = content.media.filter(item => item.mime.startsWith("image/") && item.locations.length);
  const caption = imageCaption(content.text);
  return <figure className="image-post-visual">
    <MediaList content={{ ...content, media: images.slice(0, 1) }} imagePost eagerMedia={eagerMedia}/>
    {images.length > 1 && <span className="image-post-count"><Icon name="layers" size={14}/>{images.length} photos</span>}
    {caption && <figcaption className="image-post-caption"><span>{caption}</span></figcaption>}
  </figure>;
}

export interface PostCardProps {
  post: PostView;
  /** Re-fetch after a reaction. */
  onChanged?: () => void;
  /** On the post page the body is not a link. */
  expanded?: boolean;
  reel?: { active: boolean; nearby?: boolean; mediaIndex: number };
  presentation?: "image";
  eagerMedia?: boolean;
  /** Comments stay inside their conversation rather than opening another post. */
  comment?: { onReply: () => void; onReplies: () => void; reference?: ReactNode };
}

const standaloneClaim = ({ post, expanded, reel, presentation }: PostCardProps) => !expanded && !reel && presentation !== "image" && post.state === LIFECYCLE.ACTIVE && post.audience === AUDIENCE.EVERYONE && !post.collectionId && !!post.poll?.definition.forecast;
export function PostCard(props: PostCardProps) {
  const content = usePostContent(props.post, undefined, !standaloneClaim(props));
  return <OpenedPostCard {...props} content={content}/>;
}

/** Reuse verified, locally opened content when a tag result has already read it. */
export function OpenedPostCard({ post: original, onChanged, expanded = false, content, reel, presentation, eagerMedia, comment }: PostCardProps & { content: PostContent | undefined }) {
  const navigate = useNavigate(), article = useRef<HTMLElement>(null);
  const post = useLivePostStats(original, article, !standaloneClaim({ post: original, expanded, reel, presentation }));
  const name = useProfileName(post.author);
  // A plaintext envelope is by definition an everyone post, whatever the indexer's audience field says.
  const audience = content?.status === "plain" ? AUDIENCE.EVERYONE : post.audience;
  const { resolved } = useServices();
  const muted = useSettings((s) => s.muted.includes(post.author));
  const [showMuted, setShowMuted] = useState(false);
  const deleted = post.state === LIFECYCLE.DELETED;
  const experience = usePostExperience(), can = useCanAct(), instance = useId();
  const reaction = useRef<ReactionControl>(null), share = useRef<ShareControl>(null), body = useRef<HTMLDivElement>(null);
  const returnPosition = useRef<{ windowY: number; scroll?: HTMLElement; scrollTop?: number }>(undefined);
  const kaiOpen = experience?.assistantId === instance;
  const { face: showKai, turn } = usePostFlip(!!kaiOpen);
  const readable = content?.status === "plain" || content?.status === "decrypted";
  const ask = () => {
    if (kaiOpen) { experience?.closeAssistant(); return; }
    if (!readable) return;
    void loadPostKaiPanel();
    const scroll = body.current?.closest<HTMLElement>(".conversation-scroll") ?? undefined;
    returnPosition.current = { windowY: window.scrollY, scroll, scrollTop: scroll?.scrollTop };
    body.current?.querySelectorAll<HTMLMediaElement>("video,audio").forEach(media => media.pause());
    experience?.openAssistant(instance);
  };
  useEffect(() => {
    if (showKai || turn || !returnPosition.current) return;
    const previous = returnPosition.current;
    if (previous.scroll) previous.scroll.scrollTop = previous.scrollTop ?? 0;
    else window.scrollTo({ top: previous.windowY, behavior: "instant" });
    article.current?.querySelector<HTMLButtonElement>('[aria-label="Ask KAI about this post"]')?.focus({ preventScroll: true });
    returnPosition.current = undefined;
  }, [showKai, turn]);
  const canQuote = post.state === LIFECYCLE.ACTIVE && post.audience === AUDIENCE.EVERYONE && !post.collectionId && content?.status === "plain";

  if (muted && !showMuted) {
    return (
      <article className="post post-muted">
        <p className="muted">
          Post from a muted account ({name}).{" "}
          <Button variant="ghost" onClick={() => setShowMuted(true)}>
            Show
          </Button>
        </p>
      </article>
    );
  }

  // Claims in a scrolling list are one game card, not a card nested inside
  // another post. The post page retains social reactions and discussion.
  const isClaim = post.poll && post.state === LIFECYCLE.ACTIVE && !reel && (readable && content.content.external_ref === CLAIM_MARKER || post.poll.definition.forecast);
  if (isClaim && !expanded && presentation !== "image") return <div ref={article as React.RefObject<HTMLDivElement>} className="feed-claim">
    {post.labels.length > 0 && <div className="labels" aria-label="Community labels">{post.labels.map((label, i) => <span key={i} className="chip chip-label" title={label.reason || undefined}>{label.label}</span>)}</div>}
    <Suspense fallback={<p role="status">Opening claim…</p>}><InlineClaim postId={post.postId} post={post} feed/></Suspense>
    {post.promoted && <p className="promotion-label"><Icon name="spark" size={14}/> Promoted · paid for by the author</p>}
  </div>;

  return (
    <article ref={article} tabIndex={expanded || comment ? undefined : 0} aria-keyshortcuts="Shift+F10" data-openable={!expanded && !comment && !showKai || undefined}
      onClick={event => {
        if (expanded || comment || showKai || turn || event.defaultPrevented || (event.target as Element).closest(POST_CONTROL) || window.getSelection()?.toString()) return;
        navigate(`/post/${post.postId}`);
      }}
      onKeyDown={event => { if (!expanded && !comment && !showKai && !turn && event.target === event.currentTarget && event.key === "Enter") { event.preventDefault(); navigate(`/post/${post.postId}`); } }}
      className={`post post-${audience === AUDIENCE.EVERYONE ? "public" : "friends"}${showKai ? " is-assistant" : ""}${turn ? ` post-turn-${turn}` : ""}${reel ? " reel-post" : ""}${presentation === "image" ? " image-post" : ""}`} aria-label={`Post by ${name}`}>
      {experience && <PostActionMenu host={article} disabled={showKai || !!turn} actions={[
              { id: "appreciate", label: "Appreciate", icon: "heart", disabled: !can.ok || deleted, run: () => reaction.current?.open() },
              { id: "reply", label: "Reply", icon: "message", disabled: !!comment && (!can.ok || deleted), run: () => comment ? comment.onReply() : experience.openConversation(post, onChanged) },
              { id: "share", label: "Share", icon: "share", run: () => share.current?.open() },
              { id: "kai", label: "Ask KAI", icon: "kai", disabled: !readable || deleted, run: ask },
            ]}/>}
      <header className="post-header">
        <Avatar account={post.author} name={name}/>
        <div className="post-heading"><AccountLink account={post.author} name={name} className="post-author"/><span className="post-meta"><Link className="post-permalink" to={`/post/${post.postId}`} aria-label={`Open post from ${formatDateTime(post.createdAt)}`}><time dateTime={new Date(Number(post.createdAt) || 0).toISOString()} title={formatDateTime(post.createdAt)}>{timeAgo(post.createdAt)}</time></Link>{post.versionNumber > 1 && !deleted && <> · <Link to={`/post/${post.postId}?history=1`}>Edited</Link></>}{!expanded && <PostEditLink post={post} />}</span></div>
        <span className={`chip chip-${audience === AUDIENCE.EVERYONE ? "public" : "friends"}`}><Icon name={audience === AUDIENCE.EVERYONE ? "globe" : "lock"} size={13}/>{audience === AUDIENCE.EVERYONE ? "Public" : audienceLabel(audience)}</span>
      </header>
      <div ref={body} className="post-content" hidden={showKai}>
      {post.labels.length > 0 && (
        <div className="labels" aria-label="Community labels">
          {post.labels.map((label, i) => (
            <span key={i} className="chip chip-label" title={label.reason || undefined}>
              {label.label}
            </span>
          ))}
        </div>
      )}
      {comment?.reference}
      {post.replyTo && !expanded && !comment && (
        <p className="muted">
          Reply to <Link to={`/post/${post.replyTo}`}>a post</Link>
        </p>
      )}
      {post.mediaParent && <Link className="media-source-link" to={`/post/${post.mediaParent}`}>View original collection post</Link>}
      {post.mediaItems?.length && readable ? <CollectionMedia post={post} content={content.content} expanded={expanded}/> : presentation === "image" && readable ? <ImagePostBody content={content.content} eagerMedia={eagerMedia}/> : post.poll && post.state === LIFECYCLE.ACTIVE && !reel ? <>{((content?.status === "plain" || content?.status === "decrypted") && content.content.external_ref === CLAIM_MARKER || post.poll.definition.forecast) ? <Suspense fallback={<p role="status">Opening claim…</p>}><InlineClaim postId={post.postId}/></Suspense> : <PollCard post={post} onChanged={onChanged}/>}{(content?.status === "plain" || content?.status === "decrypted") && <MediaList content={content.content}/>}</> : <PostBody content={content} expanded={expanded} reel={reel && { ...reel, active: reel.active && !kaiOpen && !experience?.conversationOpen }}/>}
      {post.quotePostId && post.quoteVersion && (content?.status === "plain" || content?.status === "decrypted") && <QuotePreview quote={{ postId: post.quotePostId, version: post.quoteVersion }}/>}
      {post.promoted && <p className="promotion-label"><Icon name="spark" size={14}/> Promoted · paid for by the author</p>}
      </div>
      {showKai && readable && <Suspense fallback={<p role="status">Opening KAI…</p>}><PostKaiPanel key={post.contentHash} post={post} content={content.content} name={name}/></Suspense>}
      <footer className="post-footer">
        <PostEconomyActions post={post} onChanged={onChanged}>
          <ReactionPicker ref={reaction} author={post.author} id={post.postId} reactions={post.reactions} disabled={deleted} onChanged={onChanged}/>
          {comment ? <><Button variant="ghost" className="engagement-icon" title="Reply to comment" aria-label="Reply to comment" disabled={!can.ok || deleted} onClick={comment.onReply}><Icon name="message" size={18}/></Button>{post.replyCount > 0 && <Button variant="ghost" className="comment-replies-count" onClick={comment.onReplies}>{post.replyCount} {post.replyCount === 1 ? "reply" : "replies"}</Button>}</> : experience ? <Button variant="ghost" className="engagement-icon" title="Comments" aria-label={`Comments (${post.replyCount})`} onClick={() => experience.openConversation(post, onChanged)}><Icon name="message" size={18}/>{post.replyCount || ""}</Button> : expanded
            ? <a className="btn btn-ghost engagement-icon" title="Comments" aria-label={`Comments (${post.replyCount})`} href="#post-comments"><Icon name="message" size={18}/>{post.replyCount || ""}</a>
            : <Link className="btn btn-ghost engagement-icon" title="Comments" aria-label={`Comments (${post.replyCount})`} to={`/post/${post.postId}#post-comments`}><Icon name="message" size={18}/>{post.replyCount || ""}</Link>}
          <ShareMenu ref={share} post={post} canQuote={canQuote}/>
          {experience && <>
            <Button variant="ghost" className="engagement-icon post-ask-kai" onClick={ask} disabled={!readable || deleted || !!turn} title={kaiOpen ? "Return to post" : "Ask KAI about this post"} aria-label="Ask KAI about this post" aria-pressed={!!kaiOpen}><Icon name="kai" size={18}/></Button>

          </>}
          <OsatEarned postId={post.postId} amount={post.appreciationEarned}/>
        </PostEconomyActions>
        {expanded && (
          <Details summary="Details">
            <dl className="kv">
              <dt>Post id</dt>
              <dd className="mono">{post.postId}</dd>
              <dt>Transaction</dt>
              <dd className="mono">{post.txId}</dd>
              <dt>Block</dt>
              <dd>{post.blockHeight}</dd>
              <dt>Network</dt>
              <dd>{resolved.network}</dd>
            </dl>
          </Details>
        )}
      </footer>
    </article>
  );
}
