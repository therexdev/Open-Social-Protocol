import { appPath } from "../../util/appPath";
import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useServices } from "../../api/services";
import { rpcRetryAt } from "../../api/rpcProvider";
import { ProfileCopyText } from "./ProfileCopyText";
import { profilePath, profileRedirectState, resolveProfileHandle } from "./profileHandle";

export function ProfileUrl({ account, handle, resolvedHandle, editing = false }: { account: string; handle?: string; resolvedHandle?: string; editing?: boolean }) {
  const { protocol } = useServices();
  const navigate = useNavigate(), location = useLocation();
  const [verified, setVerified] = useState<{ protocol: NonNullable<typeof protocol>; key: string; handle?: string; at: number }>();
  const resolvedAt = useMemo(() => Date.now(), [protocol, account, resolvedHandle]);
  const key = `${account}:${handle ?? ""}`;
  useEffect(() => {
    setVerified(undefined);
    if (!protocol || resolvedHandle) return;
    let active = true, pending = false, settled = false, attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      if (!active || pending || settled) return;
      pending = true; attempts++;
      try {
        const current = await resolveProfileHandle(protocol, account);
        if (active) { settled = true; setVerified({ protocol, key, handle: current, at: Date.now() }); }
      } catch (error) {
        // Keep the address usable, then retry after the RPC cooldown. A transient
        // failure must not leave a registered profile permanently on /u/.
        if (active && attempts < 3) timer = setTimeout(() => { void check(); }, Math.max(1000, (rpcRetryAt(error) ?? Date.now() + 3000) - Date.now()));
      } finally { pending = false; }
    };
    const retry = () => {
      if (settled || pending) return;
      clearTimeout(timer); attempts = 0; void check();
    };
    void check();
    window.addEventListener("online", retry); window.addEventListener("focus", retry);
    return () => { active = false; clearTimeout(timer); window.removeEventListener("online", retry); window.removeEventListener("focus", retry); };
  }, [protocol, account, key, resolvedHandle]);
  const current = verified?.protocol === protocol && verified?.key === key ? verified : undefined;
  const currentHandle = resolvedHandle ?? current?.handle;
  const verifiedAt = resolvedHandle ? resolvedAt : current?.at;
  const path = profilePath(account, currentHandle);
  useEffect(() => {
    if (!editing && protocol && currentHandle && location.pathname !== path && (location.pathname.replace(/\/+$/, "") === `/u/${account}` || resolvedHandle))
      navigate(path + location.search + location.hash, { replace: true, state: verifiedAt === undefined ? undefined : profileRedirectState(protocol, account, currentHandle, verifiedAt) });
  }, [editing, protocol, account, currentHandle, resolvedHandle, verifiedAt, path, location.pathname, location.search, location.hash, navigate]);
  return currentHandle ? <div className="profile-public-url">
    <p className="profile-handle"><ProfileCopyText text={`${window.location.origin}${appPath(path)}`} label={`Copy profile link for @${currentHandle}`} copiedMessage="Profile link copied">@{currentHandle}</ProfileCopyText></p>
  </div> : null;
}
