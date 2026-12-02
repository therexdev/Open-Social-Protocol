import { useEffect, useRef, useState } from "react";
import { formatWalletAmount } from "@osp/sdk";
export function OsatEarned({ amount = "0", postId }: { amount?: string; postId?: string }) {
  const [confirmed, setConfirmed] = useState<string>();
  const [pulse, setPulse] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => { if (confirmed && BigInt(amount) >= BigInt(confirmed)) setConfirmed(undefined); }, [amount, confirmed]);
  useEffect(() => {
    setConfirmed(undefined);
    const changed = (event: Event) => {
      const detail = (event as CustomEvent<{ postId: string; total: string }>).detail;
      if (detail?.postId === postId && /^\d+$/.test(detail.total)) { setConfirmed(detail.total); setPulse(true); clearTimeout(timer.current); timer.current = setTimeout(() => setPulse(false), 1400); }
    };
    window.addEventListener("osp:appreciation-changed", changed);
    return () => { clearTimeout(timer.current); window.removeEventListener("osp:appreciation-changed", changed); };
  }, [postId]);
  const total = confirmed ?? amount;
  return <div className={`osat-earned${pulse ? " is-confirmed" : ""}`} aria-live="polite" aria-atomic="true" aria-label={`Earned ${formatWalletAmount(total, 8)} OSAT`}>
    <small>Earned:</small><span>{formatWalletAmount(total, 8)} OSAT</span>
  </div>;
}
