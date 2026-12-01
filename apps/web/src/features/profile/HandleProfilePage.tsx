import { useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { normalizeHandle } from "@osp/sdk";
import { useServices } from "../../api/services";
import { Button, Card, Notice, Spinner } from "../../components/ui";
import { ProfilePage } from "./ProfilePage";
import { resolveHandleProfile } from "./profileHandle";

export function HandleProfilePage() {
  const { profileHandle = "" } = useParams();
  const { protocol } = useServices();
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ key: string; account?: string; error?: string; missing?: boolean }>();
  const handle = normalizeHandle(profileHandle);
  useEffect(() => {
    setResult(undefined);
    if (!protocol || !profileHandle.startsWith("@")) return;
    let active = true;
    void resolveHandleProfile(protocol, handle).then(account => {
      if (active) setResult({ key: profileHandle, account, missing: !account });
    }, () => { if (active) setResult({ key: profileHandle, error: "We couldn’t look up this handle. Please try again." }); });
    return () => { active = false; };
  }, [protocol, profileHandle, handle, retry]);
  if (!profileHandle.startsWith("@")) return <Navigate to="/" replace/>;
  if (!protocol) return <div className="page"><Notice kind="warning">Connect to the network to open this profile.</Notice></div>;
  if (result?.key !== profileHandle) return <Spinner label="Finding profile"/>;
  if (result.account) return <ProfilePage key={result.account} resolvedAccount={result.account} resolvedHandle={handle}/>;
  return <div className="page narrow"><Card title={result.error ? "Profile lookup unavailable" : "Handle not linked"}>
    <p>{result.error ?? `@${handle} is not linked to an Open Social profile.`}</p>
    {result.error && <Button onClick={() => setRetry(value => value + 1)}>Retry</Button>}
    <Link className="btn btn-ghost" to="/">Back to feed</Link>
  </Card></div>;
}
