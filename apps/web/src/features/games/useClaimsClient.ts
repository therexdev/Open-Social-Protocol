import { useMemo } from "react";
import { useServices } from "../../api/services";
import { ClaimsClient } from "./client";
const clients = new WeakMap<object, ClaimsClient>();
export function useClaimsClient() {
  const { protocol } = useServices();
  return useMemo(() => { if (!protocol) return; let game = clients.get(protocol); if (!game) { game = new ClaimsClient(protocol); clients.set(protocol, game); } return game; }, [protocol]);
}
