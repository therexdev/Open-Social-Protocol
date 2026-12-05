# Prediction publishing recovery — frontend 0.14.1

This is a frontend update for `/dev/temp/DB568/`. No contract upgrade or server installation is required to use it. The already-deployed v2 timing rules are retained.

The previous frontend based the maximum voting cutoff on the browser clock. Mempool validation runs at the chain clock, which can be several seconds earlier. A 30-day browser-based cutoff can therefore exceed the contract's hard 30-day maximum immediately after clicking Publish. The frontend now calculates the cap from the earlier of the freshly checked chain clock and browser time, retaining the 24-hour minimum and seven-day gap. A release-WASM regression test reproduces the rejected old cutoff and accepted corrected cutoff.

An unsuccessful confirmation read now remains within its existing polling deadline rather than immediately returning an unknown outcome. Pending game actions check their original transaction automatically every five seconds while the page is visible. The game owns one inline notice instead of displaying duplicate pending warnings. Transaction details remain available without exposing signatures or keys.

For an action already saved by an earlier frontend, **Retry saved transaction** first checks canonical inclusion. If it is still pending, it requires the original account and sponsor signatures and broadcasts an unchanged copy of that same transaction. It never obtains a new nonce, asks for a new signature, contacts a second sponsor or creates a replacement claim. Uncertain outcomes retain the original record; confirmed/reverted outcomes reconcile it. Missing sponsor signatures are reported and are not bypassed. This retry is a deliberate user action; automatic polling never broadcasts.

Upload the complete frontend ZIP contents, including `.htaccess`, into the existing DB568 folder. Refresh the page normally or with Ctrl+F5. Keep browser site data: the existing pending action is stored there. Open the same account and use Retry saved transaction if the action has not confirmed. A retry may report an actual network rejection; that information is needed if the original failure had a different cause.

The sponsor's existing generic unknown-result response can hide the original node rejection. This frontend release does not change that service or pretend that the missing transaction is confirmed. The clock issue is reproduced locally; the cause of any particular saved transaction cannot be established from its ID alone when it is absent from public transaction stores.

For the reported action, voting closes December 25, 2026 at 1:07 AM and the owner-confirmation deadline is January 15, 2027 at 1:07 AM. That corresponds to a January 1 confirmation date and a voting period below 30 days when submitted December 5. The 30-day clock-cap issue therefore does not explain this particular submission. Recovery is needed to obtain the original transaction's actual RPC result.
