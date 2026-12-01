import { useState } from "react";
import { Button, Card } from "../../components/ui";
import { useProfileInfo } from "./useProfileName";
import { ProfileEditor } from "./ProfileEditor";
import { ProfileUrl } from "./ProfileUrl";

export function ProfileSettings({ account }: { account: string }) {
  const info = useProfileInfo(account);
  const [editing, setEditing] = useState(false);
  return <Card title="Display name and handle">
    <p>{info?.displayName || "No display name set"}</p>
    <ProfileUrl account={account} handle={info?.document?.handle}/>
    {!info?.view ? <p className="hint">Your profile must be registered and loaded before you can edit it.</p>
      : editing ? <ProfileEditor key={account} account={account} view={info.view} onDone={() => setEditing(false)}/>
      : <Button onClick={() => setEditing(true)}>Edit display name and handle</Button>}
  </Card>;
}
