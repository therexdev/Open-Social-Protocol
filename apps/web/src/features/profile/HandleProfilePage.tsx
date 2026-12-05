import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import { normalizeHandle } from "@osp/sdk";
import { useServices } from "../../api/services";
import { Button, Card, Notice, Spinner } from "../../components/ui";
import { ProfilePage } from "./ProfilePage";
import { consumeProfileRedirect, readProfileRedirect, resolveHandleProfile } from "./profileHandle";

export function HandleProfilePage() {
  const { profileHandle = "" } = useParams();
  const location = useLocation();
  const { protocol } = useServices();
  const [retry, setRetry] = useState(0);
  const handle = normalizeHandle(profileHandle);
  // A query/fragment change selects a section of this same verified profile.
  // It must not unmount the page and restart its background content reads.
  const scope = useMemo(() => ({}), [protocol, handle, retry]);
  const redirect = useMemo(() => protocol ? readProfileRedirect(protocol, handle, location.state) : undefined, [protocol, handle, location.key, location.state]);
  const [loaded, setLoaded] = useState<{ scope: object; account?: string; error?: string; missing?: boolean }>();
  const result: { account?: string; error?: string; missing?: boolean } | undefined = loaded?.scope === scope ? loaded : redirect;
  useEffect(() => {
    if (!protocol || !profileHandle.startsWith("@")) return;
    if (redirect) {
      setLoaded({ scope, account: redirect.account });
      consumeProfileRedirect(protocol, location.state);
      return;
    }
    if (loaded?.scope === scope) return;
    let active = true;
    void resolveHandleProfile(protocol, handle).then(account => {
      if (active) setLoaded({ scope, account, missing: !account });
    }, () => { if (active) setLoaded({ scope, error: "We couldn’t look up this handle. Please try again." }); });
    return () => { active = false; };
  }, [scope, redirect]);
  if (!profileHandle.startsWith("@")) return <Navigate to="/" replace/>;
  if (!protocol) return <div className="page"><Notice kind="warning">Connect to the network to open this profile.</Notice></div>;
  if (!result) return <Spinner label="Finding profile"/>;
  if (result.account) return <ProfilePage key={result.account} resolvedAccount={result.account} resolvedHandle={handle}/>;
  return <div className="page narrow"><Card title={result.error ? "Profile lookup unavailable" : "Handle not linked"}>
    <p>{result.error ?? `@${handle} is not linked to an Open Social profile.`}</p>
    {result.error && <Button onClick={() => setRetry(value => value + 1)}>Retry</Button>}
    <Link className="btn btn-ghost" to="/">Back to feed</Link>
  </Card></div>;
}
