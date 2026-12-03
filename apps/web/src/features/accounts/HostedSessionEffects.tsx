import { useEffect } from "react";
import { hostedAccounts } from "../../api/hostedAccounts";
import { useVaultStore } from "../../vault/context";

/** Local lock also ends the server session; no online session automatically unlocks a wallet. */
export function HostedSessionEffects() {
  const store = useVaultStore();
  useEffect(() => store.subscribe((state, before) => {
    if (before.status === "unlocked" && state.status !== "unlocked") void hostedAccounts.logout().catch(() => {});
  }), [store]);
  return null;
}
