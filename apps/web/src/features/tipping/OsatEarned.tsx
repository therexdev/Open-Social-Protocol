import { useEffect, useState } from "react";
import { formatWalletAmount } from "@osp/sdk";
export function OsatEarned({ amount = "0", postId }: { amount?: string; postId?: string }) {
  const [confirmed, setConfirmed] = useState<string>();
  useEffect(() => { if (confirmed && BigInt(amount) >= BigInt(confirmed)) setConfirmed(undefined); }, [amount, confirmed]);
  useEffect(() => {
    setConfirmed(undefined);
    const changed = (event: Event) => {
      const detail = (event as CustomEvent<{ postId: string; total: string }>).detail;
      if (detail?.postId === postId && /^\d+$/.test(detail.total)) setConfirmed(detail.total);
    };
    window.addEventListener("osp:appreciation-changed", changed);
    return () => window.removeEventListener("osp:appreciation-changed", changed);
  }, [postId]);
  const total = confirmed ?? amount;
  return <div className="osat-earned" aria-label={`Earned ${formatWalletAmount(total, 8)} OSAT`}>
    <small>Earned:</small><span>{formatWalletAmount(total, 8)} OSAT</span>
  </div>;
}
