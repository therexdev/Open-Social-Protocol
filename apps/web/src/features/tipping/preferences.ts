import { DEFAULT_TIPPING, sanitizeTipping } from "@osp/sdk";
import { useSettings } from "../../stores/settings";
import { useMe } from "../session";

export function useTippingPreferences() {
  const me = useMe();
  const settings = useSettings();
  const scope = `${settings.network}:${me?.account ?? ""}`;
  return { scope, preferences: sanitizeTipping(settings.tipping?.[scope] ?? DEFAULT_TIPPING),
    update: (patch: Partial<typeof DEFAULT_TIPPING>) => settings.update({ tipping: { ...settings.tipping, [scope]: sanitizeTipping({ ...settings.tipping?.[scope], ...patch }) } }) };
}
