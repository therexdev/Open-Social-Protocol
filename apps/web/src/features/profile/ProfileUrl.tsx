import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useServices } from "../../api/services";
import { CopyButton } from "../../components/ui";
import { profilePath, resolveHandleProfile } from "./profileHandle";

export function ProfileUrl({ account, handle }: { account: string; handle?: string }) {
  const { protocol } = useServices();
  const navigate = useNavigate(), location = useLocation();
  const [verified, setVerified] = useState<string>();
  const key = `${account}:${handle ?? ""}`;
  useEffect(() => {
    setVerified(undefined);
    if (!protocol || !handle) return;
    let active = true;
    void resolveHandleProfile(protocol, handle).then(resolved => {
      if (active && resolved === account) setVerified(key);
    }, () => { /* Address links remain usable during an RPC outage. */ });
    return () => { active = false; };
  }, [protocol, account, handle, key]);
  const currentHandle = verified === key ? handle : undefined;
  const path = profilePath(account, currentHandle);
  useEffect(() => {
    if (currentHandle && location.pathname.startsWith("/u/")) navigate(path + location.search + location.hash, { replace: true });
  }, [currentHandle, path, location.pathname, location.search, location.hash, navigate]);
  return <div className="profile-public-url">
    {currentHandle && <p className="profile-handle">@{currentHandle}</p>}
    <CopyButton text={`${window.location.origin}${path}`} label="Copy profile link"/>
  </div>;
}
