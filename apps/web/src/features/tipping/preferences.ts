import { DEFAULT_TIPPING, sanitizeTipping } from "@osp/sdk";
import { useSettings } from "../../stores/settings";
import { useMe } from "../session";

export function useTippingPreferences() {
  const me = useMe();
  const settings = useSettings();
  const scope = `${settings.network}:${me?.account ?? ""}`;
  const saved = sanitizeTipping(settings.tipping?.[scope] ?? DEFAULT_TIPPING);
  return { scope, preferences: { ...saved, allReactions: false, reactions: [1] },
    update: (patch: Partial<typeof DEFAULT_TIPPING>) => settings.update({ tipping: { ...settings.tipping, [scope]: sanitizeTipping({ ...settings.tipping?.[scope], ...patch, allReactions: false, reactions: [1] }) } }) };
}
