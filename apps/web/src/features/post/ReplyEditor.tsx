import { useCallback, useEffect, useRef, useState } from "react";
import { LIFECYCLE } from "@osp/sdk";
import type { PostView } from "../../api/indexer";
import { useServices } from "../../api/services";
import { useLiveRefresh } from "../../api/liveUpdates";
import { Button, Notice, Spinner } from "../../components/ui";
import { useVault } from "../../vault/context";
import { errorMessage } from "../../util/format";
import { PrivateReply } from "./PrivateReply";

/** Keep a parked draft, but check the current parent and audience on activation. */
export function ReplyEditor({ postId, active, onSubmitted, onCancel }: {
  postId: string; active: boolean; onSubmitted: () => void; onCancel: () => void;
}) {
  const { indexer } = useServices(), viewer = useVault(s => s.session?.identity.account);
  const [post, setPost] = useState<PostView>(), [error, setError] = useState("");
  const generation = useRef(0), request = useRef(0);
  const refresh = useCallback(async () => {
    const version = generation.current, call = ++request.current;
    try {
      const found = await indexer.post(postId, viewer);
      if (generation.current !== version || request.current !== call) return;
      if (!found || found.postId !== postId || found.state !== LIFECYCLE.ACTIVE) {
        setError("This comment is no longer accepting replies."); return;
      }
      setPost(found); setError("");
    } catch (cause) { if (generation.current === version && request.current === call) setError(errorMessage(cause)); }
  }, [indexer, viewer, postId]);
  useEffect(() => {
    generation.current++; setPost(undefined); setError("");
    return () => { generation.current++; };
  }, [indexer, viewer, postId]);
  useEffect(() => { if (active) void refresh(); }, [active, refresh]);
  useLiveRefresh(indexer, refresh, active);
  return <>
    {error && <Notice kind="error">{error} <Button onClick={() => void refresh()}>Retry</Button><Button variant="ghost" onClick={onCancel}>Cancel</Button></Notice>}
    {!post && !error && <Spinner label="Checking reply audience"/>}
    {post && <div hidden={!!error}><PrivateReply post={post} docked onSubmitted={onSubmitted} onCancel={onCancel}/></div>}
  </>;
}
