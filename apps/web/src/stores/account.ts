/** Registration state of the signed-in account (chain first, indexer as a fallback). */
import { create } from "zustand";
import type { IdentityRecord } from "@osp/sdk";
import type { Services } from "../api/services";

export type Registration = "unknown" | "checking" | "registered" | "unregistered" | "unavailable";

interface AccountState {
  account?: string;
  registration: Registration;
  checking: boolean;
  record?: IdentityRecord;
  checkedAt?: number;
  check(services: Services, account: string, force?: boolean): Promise<Registration>;
  markRegistered(account: string, record?: IdentityRecord): void;
  reset(): void;
}

let checkVersion = 0;
let checkingServices: Services | undefined;

export const useAccount = create<AccountState>()((set, get) => ({
  registration: "unknown",
  checking: false,
  async check(services, account, force = false) {
    const state = get();
    if (!force && state.account === account && state.registration === "registered") return state.registration;
    if (state.account === account && state.checking && checkingServices === services) return state.registration;
    const version = ++checkVersion;
    checkingServices = services;
    // A periodic/focus retry must not replace an open registration form with a
    // spinner and discard its name/handle. Only initial or changed-network checks
    // replace the last settled state.
    const retain = !force && state.account === account && state.registration !== "unknown" && state.registration !== "checking";
    set({ account, checking: true, registration: retain ? state.registration : "checking",
      ...(!retain && { record: undefined, checkedAt: undefined }) });
    let result: Registration = "unavailable";
    let record: IdentityRecord | undefined;
    if (services.protocol) {
      try {
        const response = await services.protocol.reads.identity.get_identity({ account });
        record = response?.value;
        result = record ? "registered" : "unregistered";
      } catch {
        result = "unavailable";
      }
    }
    if (result === "unavailable" && services.indexer.configured) {
      try {
        const profile = await services.indexer.profile(account);
        result = profile ? "registered" : services.protocol ? "unregistered" : "unavailable";
      } catch {
        // keep unavailable
      }
    }
    if (version !== checkVersion || get().account !== account) return get().registration;
    set({ registration: result, checking: false, record, checkedAt: Date.now() });
    return result;
  },
  markRegistered(account, record) {
    checkVersion++;
    set({ account, registration: "registered", checking: false, record, checkedAt: Date.now() });
  },
  reset() {
    checkVersion++;
    checkingServices = undefined;
    set({ account: undefined, registration: "unknown", checking: false, record: undefined, checkedAt: undefined });
  },
}));
