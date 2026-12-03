import { useEffect, useState } from "react";
import { hostedAccounts, type AccountsConfig } from "../../api/hostedAccounts";

export function useAccountsConfig() {
  const [config, setConfig] = useState<AccountsConfig>(), [loading, setLoading] = useState(true), [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    void hostedAccounts.config().then(value => { if (active) setConfig(value); }, () => { if (active) setConfig(undefined); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [attempt]);
  return { config, loading, retry: () => setAttempt(value => value + 1) };
}
