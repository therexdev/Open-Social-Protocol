import { useEffect, useState } from "react";
import { AUDIENCE } from "@osp/sdk";
import type { PostView } from "../../api/indexer";
import { useServices } from "../../api/services";
import { Notice } from "../../components/ui";
import { useVault } from "../../vault/context";
import { errorMessage } from "../../util/format";
import { ComposerForm, type ComposerFormProps } from "../composer/ComposerForm";
import { usePostContent } from "../feed/usePostContent";
import { threadFriends } from "./replyAudience";

export function PrivateReply({post,editor,docked=false,onSubmitted,onCancel}:{post:PostView;editor?:ComposerFormProps;docked?:boolean;onSubmitted:NonNullable<ComposerFormProps["onSubmitted"]>;onCancel:()=>void}) {
  const opened = usePostContent(post);
  const { protocol, indexer } = useServices();
  const me = useVault(s => s.session?.identity.account);
  const [friends, setFriends] = useState<Awaited<ReturnType<typeof threadFriends>>>();
  const [error, setError] = useState("");
  const fromFriends = post.audience === AUDIENCE.FRIENDS;
  useEffect(() => {
    let active = true;
    setFriends(undefined); setError("");
    if (fromFriends && me && protocol) void threadFriends(protocol, indexer, post.author, me)
      .then(value => { if (active) setFriends(value); })
      .catch(e => { if (active) setError(errorMessage(e)); });
    return () => { active = false; };
  }, [fromFriends, post.author, post.contentHash, me, protocol, indexer]);
  if (error) return <Notice kind="error">{error}</Notice>;
  if (post.audience !== AUDIENCE.EVERYONE && opened && !("content" in opened))
    return <Notice>{"message" in opened ? opened.message : "This thread is unavailable."}</Notice>;
  if (post.audience !== AUDIENCE.EVERYONE && (!opened || (fromFriends && !friends)))
    return <Notice>Verifying this private thread’s audience…</Notice>;
  const allowed = friends?.selected ?? (opened && "content" in opened ? [...new Set([post.author, ...(opened.content.share_with ?? [])])] : []);
  const restricted = post.audience !== AUDIENCE.EVERYONE;
  if (editor && restricted && editor.edit?.audience === AUDIENCE.FRIENDS && !(fromFriends && me === post.author)) {
    return <Notice>This older comment used its author’s friends list. Write a new reply to share an update with the current thread readers.</Notice>;
  }
  // A public comment may predate its parent's move to Private. Its next edit
  // must join the current thread audience instead of retaining a locked Public value.
  const moveToThread = restricted && editor?.edit?.audience === AUDIENCE.EVERYONE;
  const selected = moveToThread ? allowed : editor
    ? (editor.selectedAccounts ?? []).filter(account => !restricted || allowed.includes(account))
    : allowed;
  return <>
    {restricted && <p className="hint">This reply will be encrypted for the readers of this thread.</p>}
    <ComposerForm {...editor} key={post.contentHash} replyTo={post.postId}
      edit={moveToThread && editor?.edit ? { ...editor.edit, audience: AUDIENCE.CUSTOM } : editor?.edit}
      defaultAudience={moveToThread ? AUDIENCE.CUSTOM : editor?.defaultAudience ?? (restricted ? AUDIENCE.CUSTOM : AUDIENCE.EVERYONE)}
      replyGuard={restricted ? { parentHash: post.contentHash, friendsEpoch: friends?.epoch } : undefined}
      selectedAccounts={selected} collectionId={post.collectionId} audienceLocked={restricted}
      compact dockedReply={docked} onSubmitted={onSubmitted} onCancel={onCancel}/>
  </>;
}
