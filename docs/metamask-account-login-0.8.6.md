# MetaMask account login 0.8.6

MetaMask joins Google, X, and email as a way to create or open an Open Social
account. New users connect an Ethereum account and approve a readable sign-in
message. Existing users unlock their Open Social account and link MetaMask from
Linked accounts. Signing with the same Ethereum account on another device opens
the same Open Social wallet.

The Ethereum address is a login identity for the separate Open Social/Koinos
wallet. The existing hosted encrypted recovery service holds the Open Social
recovery data, with the same trust model as Google and X login. MetaMask's private
key and recovery phrase are never requested or sent to Open Social. Open Social
does not derive wallet keys from a signature.

The signature is a short-lived Sign-In with Ethereum (ERC-4361) message using
`personal_sign`. There is no Ethereum transaction, gas payment, token approval,
balance requirement, or on-chain account-linking operation. Normal Open Social
registration and social actions keep their existing Koinos behavior.

## Update the existing accounts service

Download the pinned source archive in the release reply and extract it into
`/opt/osp-metamask-login-0.8.6`. From that directory:

```sh
sudo bash ops/accounts/update-with-backup.sh
```

The updater uses the existing `osp-accounts` Compose project, volume
`osp-accounts_accounts-data`, and `/etc/osp/accounts.env`. It preserves the running
image, builds the new image before downtime, briefly stops accounts to back up the
complete data directory, and recreates the service on the same volume. It prints
a private backup directory and a code-only rollback command.

The image installs the pinned signature-verification dependency automatically.
Do not overwrite `/etc/osp/accounts.env` with the example, change the master key,
or remove the existing database volume. Google, email, X, recovery keys, and the
revocation journal remain in place. There is no database schema-version change.

MetaMask login is enabled by default. It needs no OAuth app, client secret, new
hostname, DNS change, certificate, or callback route. If you previously added
`OSP_ACCOUNTS_METAMASK_ENABLED=false`, remove it or change it to `true` before
recreating the service. That setting can also disable this provider later without
removing the account data.

Check the running service:

```sh
curl --fail --silent --show-error --max-time 15 --write-out '\n' \
  https://accounts.opensocial.online/healthz
curl --fail --silent --show-error --max-time 15 --write-out '\n' \
  https://accounts.opensocial.online/api/accounts/config
```

Look for `"metamaskEnabled":true`. This release includes the X implementation
from 0.8.5; X still needs its own configured credentials if you want to enable it.
No indexer, sponsor, or contract deployment is needed for MetaMask login.

## Upload the frontend

Upload the contents of `OpenSocial-MetaMask-Login-0.8.6-Frontend.zip` into the
existing `public_html`, preserving the folder structure and `.htaccess`. Upload
`assets/` first, followed by `index.html` and `sw.js`. Keep old hashed assets
temporarily for open browser tabs. Refresh normally or accept the app update;
do not clear wallet/site storage.

## Connect and test

1. Unlock your existing Open Social account and note its wallet address.
2. Open Linked accounts and accept the hosted recovery explanation.
3. Choose Continue with MetaMask, select the intended Ethereum account, and review
   the sign-in message. It identifies Open Social and, for linking, your existing
   Open Social account.
4. Approve the message. The Ethereum address should appear in Linked accounts;
   the Open Social wallet address should stay unchanged.
5. On another device, sign in using that same Ethereum account. Check that it
   opens the original Open Social wallet.
6. Download and verify the Open Social recovery file. Unlinking MetaMask leaves
   recovery-file access available; other linked methods continue to work.

Each Ethereum address is a separate login identity, even when several addresses
are managed in the same MetaMask app. To change the linked address, link the new
one first and then unlink the old one. An address already linked to another Open
Social wallet cannot silently move or merge that wallet.

Switching MetaMask accounts or networks during a sign-in cancels that attempt.
After sign-in completes, changing the selected MetaMask address does not silently
switch the active Open Social account. Connecting a wallet alone is not login;
the matching one-use signature must be verified first.

The desktop extension and MetaMask's own browser use the wallet's selected
Ethereum network. Without an injected wallet, the official MetaMask Connect SDK
offers a desktop QR code or mobile deep link and requests Ethereum Mainnet for
its sign-in session. No ETH balance or gas is needed. This SDK loads only after
the user chooses MetaMask; ordinary feed loads and the initial offline cache do
not download it. Its network configuration uses PublicNode's public Ethereum
endpoint without an API key; backend signature verification remains offline.
The application requests only wallet accounts, chain ID, and a readable message
signature. MetaMask's own relay is used for remote wallet connections.

If you cancel while the QR/deep-link connection is still opening, refresh the
page before starting another remote MetaMask connection. This prevents a late
SDK response from affecting a newer attempt. A normal refresh preserves the
Open Social wallet and recovery data; do not clear browser storage.

## Recovery and supported accounts

Exported Open Social recovery files remain independent of MetaMask, Google, X,
and email. Losing the MetaMask wallet does not remove access through another
linked method or the recovery file. Removing the final online sign-in method
erases hosted recovery access and its per-vault encryption key using the existing
unlink protections. Old copied recovery files remain capable of opening the
wallet, as before.

This version verifies ordinary Ethereum key signatures (EOAs), including keys
whose address has delegated EIP-7702 code. ERC-1271 smart-contract wallet
signatures are not supported. Ethereum addresses are login identifiers; they do
not become Koinos addresses or email transfer aliases. Existing Open Social
address, registered-handle, and opted-in verified-email transfers are unchanged.

## Security and rollback

The backend generates the exact message with the website origin, address,
chain ID, intent, random nonce, issuance and expiry time. A separate HttpOnly
cookie binds each challenge to the browser. It is consumed once, and linking also
requires a fresh signature from the existing Open Social wallet. New challenges,
cancellation, and unlinking invalidate earlier attempts. No Ethereum RPC is
needed for backend signature verification.

Use the rollback command printed by the updater to restore the earlier image
while retaining current data and environment. Do not restore an old database or
revocation journal simply to roll back code; that can undo later unlinking.

## Validation

- 64 accounts tests passed after a clean standalone production dependency install.
- 933 web tests passed, with 2 existing skipped tests. After the final SDK
  cancellation adjustment, all 21 provider tests and the web typecheck passed.
- 11 deployment-helper tests passed, including backup and code-only rollback.
- A clean root dependency install passed with the locked versions.
- The production mainnet build and distribution smoke test passed.
- Chromium passed 40 browser assertions in 11 isolated contexts, with 10 real
  signatures verified by the accounts server. These cover new and existing
  accounts, a separate browser opening the same wallet, recovery export,
  unlinking, stale attempts, rejected signatures, and narrow mobile layout.
  There were no uncaught JavaScript errors or external requests.

The browser checks use synthetic Ethereum providers with real cryptographic
signatures against the real local accounts service. Actual MetaMask extension,
phone, and QR/relay acceptance have not been exercised here. Complete the
connection checks above after deploying, including the phone/QR path if used.

References:

- [Sign-In with Ethereum](https://eips.ethereum.org/EIPS/eip-4361)
- [MetaMask message signing](https://docs.metamask.com/metamask-connect/evm/guides/sign-data/)
- [MetaMask Connect](https://docs.metamask.com/metamask-connect/evm/quickstart/javascript/)
- [Multiple wallet discovery](https://eips.ethereum.org/EIPS/eip-6963)
- [PublicNode Ethereum endpoint](https://ethereum.publicnode.com/)
