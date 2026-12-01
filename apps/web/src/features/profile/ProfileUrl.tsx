import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useServices } from "../../api/services";
import { rpcRetryAt } from "../../api/rpcProvider";
import { CopyButton } from "../../components/ui";
import { profilePath, resolveProfileHandle } from "./profileHandle";

export function ProfileUrl({ account, handle, resolvedHandle }: { account: string; handle?: string; resolvedHandle?: string }) {
  const { protocol } = useServices();
  const navigate = useNavigate(), location = useLocation();
  const [verified, setVerified] = useState<{ key: string; handle?: string }>();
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
        if (active) { settled = true; setVerified({ key, handle: current }); }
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
  const currentHandle = resolvedHandle ?? (verified?.key === key ? verified.handle : undefined);
  const path = profilePath(account, currentHandle);
  useEffect(() => {
    if (currentHandle && location.pathname !== path && (location.pathname.replace(/\/+$/, "") === `/u/${account}` || resolvedHandle))
      navigate(path + location.search + location.hash, { replace: true });
  }, [account, currentHandle, resolvedHandle, path, location.pathname, location.search, location.hash, navigate]);
  return <div className="profile-public-url">
    {currentHandle && <p className="profile-handle">@{currentHandle}</p>}
    <CopyButton text={`${window.location.origin}${path}`} label="Copy profile link"/>
  </div>;
}
