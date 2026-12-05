import { appPath } from "../../util/appPath";
import { useEffect, useState } from "react";
import { checkHandle, handleError, nicknameRegistry, normalizeHandle, type ProtocolClient } from "@osp/sdk";
import { Field } from "../../components/ui";
import { profilePath } from "./profileHandle";

export function HandleField({ client, account, value, onChange, disabled = false }: {
  client?: ProtocolClient; account: string; value: string; onChange: (value: string) => void; disabled?: boolean;
}) {
  const supported = !!client && !!nicknameRegistry(client.deployment);
  const [result, setResult] = useState<{ value: string; message: string; error?: boolean }>();
  const syntax = value ? handleError(value) : undefined;
  useEffect(() => {
    setResult(undefined);
    if (!client || !supported || !value || syntax) return;
    let active = true;
    const timer = setTimeout(() => {
      void checkHandle(client, account, value).then(state => {
        if (active) setResult({ value, message: state === "owned" ? "You own this handle. It will be linked to your profile." : "Available. It will be registered when you save." });
      }, error => { if (active) setResult({ value, message: error instanceof Error ? error.message : "Could not check this handle. Try again.", error: true }); });
    }, 500);
    return () => { active = false; clearTimeout(timer); };
  }, [client, supported, account, value, syntax]);
  const current = result?.value === value ? result : undefined;
  return <div className="handle-setting">
    <Field label="Custom handle (optional)" hint="Your handle is your public profile URL. Leave it blank to use your wallet address. Your display name is separate."
      error={syntax ?? (current?.error ? current.message : undefined)}>
      {id => <input id={id} value={value} onChange={event => onChange(normalizeHandle(event.target.value))}
        placeholder="your-handle" maxLength={33} autoCapitalize="none" autoCorrect="off" spellCheck={false}
        disabled={disabled || !supported} aria-invalid={!!syntax || !!current?.error} />}
    </Field>
    <p className="hint handle-url">{window.location.origin}{appPath(profilePath(account, !syntax ? value : ""))}</p>
    {!supported ? <p className="hint">Custom handles are available on Koinos mainnet.</p>
      : value && !syntax && !current?.error && <p className="hint" role="status">{current?.message ?? "Checking handle…"}</p>}
    <p className="hint">Registered handles use Koinos Nicknames. Taken names and names too similar to existing ones cannot be registered.</p>
  </div>;
}
