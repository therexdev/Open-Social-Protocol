import type { GameClaim } from "@osp/sdk";
import type { PostView } from "../../api/indexer";
import { useVault } from "../../vault/context";
import { ShareMenu } from "../feed/ShareMenu";
import { claimShareUrl } from "./client";
export function ClaimShareMenu({ claim }: { claim: GameClaim }) {
  const unlocked = useVault(state => state.status === "unlocked");
  return <ShareMenu post={{ postId: claim.id, contentHash: claim.contentHash ?? "" } as PostView}
    canQuote={unlocked && !!claim.contentHash} title="Share this claim"
    shareText={`Claim: ${claim.statement}\n\nProve me wrong!`} shareUrl={claimShareUrl(claim.id)}/>;
}
