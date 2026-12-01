import { ZoomableImage } from "../../components/ZoomableImage";
import { useEffect, useRef, useState } from "react";
import { contentHash, photoCost, PHOTO_MAX_BYTES, HOSTED_MEDIA_DEFAULT_MAX_BYTES, photoLocation, profilePhotoId, toBase64url, prepareHandle, normalizeHandle } from "@osp/sdk";
import { HandleField } from "./HandleField";
import { usesExternalMedia } from "../../api/mediaStorage";
import { buildProfileDocument, parseProfileUri, PROFILE_URI_MAX_CHARS } from "../../api/profiles";
import type { ProfileView } from "../../api/indexer";
import { rememberMediaBytes } from "../../api/mediaCache";
import { Button, Field, Notice } from "../../components/ui";
import { useProfiles } from "../../stores/profiles";
import { submitAction } from "../../tx/submit";
import { useVaultStore } from "../../vault/context";
import { PhotoReadError, preparePhoto } from "../composer/preparePhoto";
import { archivePhoto } from "../composer/archivePhoto";
import { useSubmitContext } from "../session";

type Slot = "avatar" | "banner";
type SelectedPhoto = { bytes: Uint8Array; digest: Uint8Array };

function Preview({ bytes, label }: { bytes: Uint8Array; label: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const next = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [bytes]);
  return url ? <ZoomableImage className="profile-editor-preview" src={url} alt={label}/> : null;
}

export function ProfileEditor({ account, view, onDone }: { account: string; view: ProfileView; onDone: (handle?: string) => void }) {
  const ctx = useSubmitContext(), vault = useVaultStore();
  const hosted = !!ctx && usesExternalMedia(ctx.client);
  // Snapshot the profile once. A background indexer refresh must not replace the
  // form's base document while an edit is in progress.
  const [original] = useState(view);
  const [base] = useState(() => parseProfileUri(original.profileUri));
  const [name, setName] = useState(base?.display_name ?? ""), [bio, setBio] = useState(base?.bio ?? "");
  const [handle, setHandle] = useState(base?.handle ?? "");
  const [photos, setPhotos] = useState<Partial<Record<Slot, SelectedPhoto>>>({});
  const [preparing, setPreparing] = useState(false), [saving, setSaving] = useState(false), [error, setError] = useState("");
  const [failedPhoto, setFailedPhoto] = useState<Slot>();
  const filePicker = useRef<HTMLInputElement>(null);
  const active = useRef(true), busy = useRef(false);
  const prepareController = useRef<AbortController | undefined>(undefined);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; prepareController.current?.abort(); };
  }, []);
  const document = buildProfileDocument({
    ...base, display_name: name.trim(), bio: bio.trim(), handle: normalizeHandle(handle),
    ...(photos.avatar && { avatar: undefined, avatar_photo_hash: photos.avatar.digest }),
    ...(photos.banner && { banner_photo_hash: photos.banner.digest }),
  });
  const remaining = PROFILE_URI_MAX_CHARS - document.uri.length;
  const choose = async (slot: Slot, file?: File) => {
    if (!file || busy.current) return;
    const controller = new AbortController(); prepareController.current = controller;
    setPreparing(true); setError(""); setFailedPhoto(undefined); busy.current = true;
    try {
      const bytes = await preparePhoto(file, controller.signal, hosted ? HOSTED_MEDIA_DEFAULT_MAX_BYTES : slot === "avatar" ? 128 * 1024 : PHOTO_MAX_BYTES);
      if (active.current) setPhotos(previous => ({ ...previous, [slot]: { bytes, digest: contentHash(bytes) } }));
    } catch (e) {
      if (active.current) {
        setError(e instanceof Error ? e.message : String(e));
        if (e instanceof PhotoReadError) setFailedPhoto(slot);
      }
    } finally {
      busy.current = false;
      if (active.current) setPreparing(false);
    }
  };

  const save = async () => {
    if (!ctx || busy.current || remaining < 0) return;
    const session = vault.getState().session;
    if (!session || session.identity.account !== account) return;
    const assertActive = () => {
      if (!active.current || vault.getState().session !== session) throw Error("Unlock this account and reopen its profile to continue.");
    };
    const checkProfile = async () => {
      assertActive();
      const current = (await ctx.client.reads.identity.get_identity({ account }))?.value;
      if (!current || current.profile_uri !== original.profileUri) throw Error("Your profile changed. Reload it before saving this edit.");
      assertActive();
    };

    setSaving(true); setError(""); busy.current = true;
    try {
      await checkProfile();
      const selectedHandle = normalizeHandle(handle);
      // Revalidate even unchanged handles when saving. Clearing the preference
      // keeps the registered nickname in the wallet and needs no registry call.
      const handleOps = selectedHandle ? await prepareHandle(ctx.client, account, selectedHandle, ctx.signer.getAddress()) : [];
      assertActive();
      for (const photo of Object.values(photos)) {
        if (!photo) continue;
        const url = photoLocation(ctx.client.deployment.contracts.publications.address, profilePhotoId(account, photo.digest));
        await archivePhoto({ url, mime: "image/jpeg", size: photo.bytes.length, contentHash: photo.digest, archiveBytes: toBase64url(photo.bytes) }, ctx, account, assertActive);
        rememberMediaBytes(url, toBase64url(photo.digest), photo.bytes);
      }
      const op = await ctx.client.ops.identity.update_profile({ account, profile_hash: document.hash, profile_uri: document.uri });
      await submitAction(ctx, [...handleOps, op], { label: "Saving your profile", success: "Profile saved", beforeSubmit: checkProfile });
      useProfiles.getState().set(account, { ...original, profileHash: toBase64url(document.hash), profileUri: document.uri });
      if (active.current) onDone(selectedHandle);
    } catch (e) {
      if (active.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      busy.current = false;
      if (active.current) setSaving(false);
    }
  };

  return <form onSubmit={event => { event.preventDefault(); void save(); }}>
    <Field label="Display name">{id => <input id={id} value={name} onChange={e => setName(e.target.value)} maxLength={64} disabled={saving}/>}</Field>
    <HandleField client={ctx?.client} account={account} value={handle} onChange={setHandle} disabled={saving}/>
    {base?.handle && !handle && <p className="hint">Your profile will use its wallet-address URL. You will still own your registered handle.</p>}
    <Field label="About you">{id => <textarea id={id} value={bio} onChange={e => setBio(e.target.value)} rows={3} maxLength={300} spellCheck disabled={saving}/>}</Field>
    <div className="profile-editor-photos">{(["avatar", "banner"] as const).map(slot => {
      const label = slot === "avatar" ? "Profile picture" : "Profile banner", selected = photos[slot];
      return <div key={slot}>
        <Field label={label}>{id => <input id={id} type="file" accept="image/*" disabled={preparing || saving} onChange={e => {
          const input = e.currentTarget, file = input.files?.[0];
          // Preserve the mobile provider's file handle until its bytes are copied.
          void choose(slot, file).finally(() => { input.value = ""; });
        }}/>}</Field>
        {selected && <><Preview bytes={selected.bytes} label={label}/><p className="hint">{!hosted && `${photoCost(selected.bytes.length)} photo usage units · `}{Math.ceil(selected.bytes.length / 1024)} KiB{hosted && " · hosted image"}</p>
          <Button variant="ghost" disabled={saving} onClick={() => setPhotos(previous => ({ ...previous, [slot]: undefined }))}>Discard selection</Button></>}
      </div>;
    })}</div>
    <p className="hint">{preparing ? "Preparing image…" : hosted ? "Profile images are public and stored on the content host. Saving is included in free usage." : "Profile images are public. Saving uses the same free and regenerating OSAT capacity as other photos."}</p>
    {remaining < 0 && <Notice kind="warning">Shorten your bio or display name to fit the on-chain profile. The reference exceeds the limit by {-remaining} characters.</Notice>}
    <input ref={filePicker} className="visually-hidden" type="file" aria-label="Choose profile image from files" disabled={preparing || saving} onChange={event => {
      const input = event.currentTarget, slot = failedPhoto, file = input.files?.[0];
      if (slot) void choose(slot, file).finally(() => { input.value = ""; });
    }}/>
    {error && <Notice kind="error">{error}
      {failedPhoto && <div className="row"><Button disabled={preparing || saving} onClick={() => filePicker.current?.click()}>Choose from files</Button></div>}
    </Notice>}
    <div className="row"><Button type="submit" variant="primary" busy={saving} disabled={preparing || remaining < 0 || !ctx}>Save profile</Button>
      <Button variant="ghost" onClick={() => onDone(base?.handle)} disabled={saving}>Cancel</Button></div>
  </form>;
}
